import { streamText, stepCountIs, type LanguageModel, type ModelMessage } from 'ai'
import type { AIMessage, AIProvider } from '../../../shared/types'
import type { ChatRun } from './events'
import { createProjectTools, createDatabaseTools, describeToolResult } from './projectTools'
import { describeAIError } from './errors'
import { buildSystemPrompt } from './systemPrompt'
import { binaryParts, renderUserMessage, withinBinaryBudget } from './attachments'
import { logger } from '../LoggerService'

export const MAX_STEPS = 10

/** The conversation as the SDK wants it: a system message, then user/assistant text; every user turn carries its context block. */
export function toModelMessages(messages: AIMessage[], system: string): ModelMessage[] {
  const out: ModelMessage[] = [{ role: 'system', content: system }]
  for (const m of withinBinaryBudget(messages)) {
    if (m.role === 'user') {
      const files = binaryParts(m)
      if (!files.length) {
        out.push({ role: 'user', content: renderUserMessage(m) })
        continue
      }
      // images and PDFs as real input, after the text
      out.push({
        role: 'user',
        content: [
          { type: 'text', text: renderUserMessage(m) },
          ...files.map((f) =>
            f.kind === 'image'
              ? {
                  type: 'image' as const,
                  image: Buffer.from(f.data!, 'base64'),
                  mediaType: f.mediaType
                }
              : {
                  type: 'file' as const,
                  data: Buffer.from(f.data!, 'base64'),
                  mediaType: 'application/pdf',
                  filename: f.name
                }
          )
        ]
      })
    } else if (m.role === 'assistant' && m.content)
      out.push({ role: 'assistant', content: m.content })
  }
  return out
}

/** One assistant turn through the Vercel AI SDK, tools included. */
export async function streamVercel(
  run: ChatRun,
  model: LanguageModel,
  provider: AIProvider,
  projectPath: string | undefined
): Promise<void> {
  const { conversationId, messageId, emit } = run
  const system = buildSystemPrompt(provider, run.settings.basePrompt || '')
  // Many Ollama models reject tool definitions
  const denied = new Set<string>() // runs and writes the user did not let through
  const staged = new Set<string>() // writes the user staged in the grid
  const tools =
    projectPath && provider !== 'ollama'
      ? {
          ...createProjectTools(run, projectPath, denied),
          ...createDatabaseTools(run, { denied, staged })
        }
      : undefined
  let failed = false
  let usage: { tokens: number } | undefined
  // Tool calls that have not reported back yet: a failed stream settles them as not run
  const open = new Map<string, string>()

  const result = streamText({
    model,
    messages: toModelMessages(run.messages, system),
    tools,
    stopWhen: stepCountIs(tools ? MAX_STEPS : 1),
    abortSignal: run.signal,
    onError: ({ error }) => {
      // Reported through the 'error' part below; this keeps it in the main log too
      logger.debug('AI stream error', error instanceof Error ? error.message : String(error))
    }
  })

  for await (const part of result.fullStream) {
    switch (part.type) {
      case 'text-delta':
        emit.streamChunk({ conversationId, messageId, delta: part.text, done: false })
        break
      case 'tool-call':
        open.set(part.toolCallId, part.toolName)
        emit.toolActivity({
          conversationId,
          messageId,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          phase: 'call',
          input: part.input as Record<string, unknown>
        })
        break
      case 'tool-result':
        open.delete(part.toolCallId)
        emit.toolActivity({
          conversationId,
          messageId,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          phase: 'result',
          summary: describeToolResult(part.toolName, part.output),
          outcome: denied.has(part.toolCallId)
            ? 'denied'
            : staged.has(part.toolCallId)
              ? 'staged'
              : 'ok'
        })
        break
      case 'tool-error':
        open.delete(part.toolCallId)
        emit.toolActivity({
          conversationId,
          messageId,
          toolCallId: part.toolCallId,
          toolName: part.toolName,
          phase: 'error',
          summary: part.error instanceof Error ? part.error.message : String(part.error),
          outcome: 'error'
        })
        break
      case 'finish': {
        // The whole turn's tokens, for the answer's footer
        const total = part.totalUsage?.totalTokens
        if (typeof total === 'number') usage = { tokens: total }
        break
      }
      case 'error': {
        const info = describeAIError(part.error, provider)
        if (info.kind !== 'cancelled') {
          failed = true
          emit.streamError({ conversationId, error: info })
        }
        break
      }
      default:
        break
    }
    if (failed) break
  }

  if (failed) {
    // A tool may still be waiting on the user; the model will never read its answer now
    run.requests.rejectAll(conversationId, 'the request failed')
    // A call the SDK never ran would keep its row spinning
    for (const [toolCallId, toolName] of open) {
      emit.toolActivity({
        conversationId,
        messageId,
        toolCallId,
        toolName,
        phase: 'error',
        summary: 'Not run: the request failed',
        outcome: 'error'
      })
    }
    return
  }
  // Stopped: the renderer has already moved on, and a late done would end its next turn
  if (run.signal.aborted) return
  emit.streamChunk({
    conversationId,
    messageId,
    delta: '',
    done: true,
    ...(usage ? { usage } : {})
  })
}

import { z } from 'zod'
import { relative } from 'path'
import type { ToolRequest } from '../../../shared/types'
import type { ChatRun } from './events'
import { claudeCodeError, CLAUDE_CODE_MAX_TURNS } from './errors'
import {
  isBlacklisted,
  withinProject,
  runRequestText,
  EXECUTE_TINKER_DESCRIPTION
} from './projectTools'
import { buildSystemPrompt } from './systemPrompt'
import { logger } from '../LoggerService'

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk')
export type AgentSdk = Pick<Sdk, 'query' | 'createSdkMcpServer' | 'tool'>
type HookCallback = import('@anthropic-ai/claude-agent-sdk').HookCallback
type CanUseTool = import('@anthropic-ai/claude-agent-sdk').CanUseTool
type Options = import('@anthropic-ai/claude-agent-sdk').Options

let sdkPromise: Promise<AgentSdk> | null = null
/** ESM-only package, so it is loaded on first use. */
export function loadAgentSdk(): Promise<AgentSdk> {
  if (!sdkPromise) sdkPromise = import('@anthropic-ai/claude-agent-sdk')
  return sdkPromise
}

const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'])

function fileOf(input: Record<string, unknown>): string | null {
  const p = input.file_path ?? input.notebook_path
  return typeof p === 'string' ? p : null
}

/** Denies the same secret files `read_file` refuses, and anything outside the project. */
export function blacklistHook(projectPath: string): HookCallback {
  return async (input) => {
    if (input.hook_event_name !== 'PreToolUse' || !FILE_TOOLS.has(input.tool_name)) return {}
    const file = fileOf((input.tool_input ?? {}) as Record<string, unknown>)
    if (!file) return {}
    const deny = (reason: string) => ({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse' as const,
        permissionDecision: 'deny' as const,
        permissionDecisionReason: reason
      }
    })
    if (isBlacklisted(file)) {
      return deny(`Laradebug blocks access to ${relative(projectPath, file) || file}`)
    }
    if (!withinProject(projectPath, file)) {
      return deny('Laradebug only allows files inside the project')
    }
    return {}
  }
}

/** The card title for a permission request. */
export function describeClaudeTool(
  toolName: string,
  input: Record<string, unknown>,
  projectPath: string
): string {
  const file = fileOf(input)
  const rel = file ? relative(projectPath, file) || file : ''
  switch (toolName) {
    case 'Bash':
      return 'Run a command'
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return `Edit ${rel}`
    case 'Write':
      return `Write ${rel}`
    case 'WebFetch':
      return `Fetch ${String(input.url ?? '')}`
    case 'WebSearch':
      return `Search the web for "${String(input.query ?? '')}"`
    default:
      return `Use ${toolName}`
  }
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .map((b) =>
        b && typeof b === 'object' && 'text' in b ? String((b as { text: unknown }).text) : ''
      )
      .join('')
  }
  return ''
}

function firstLine(text: string): string {
  return text.split('\n')[0].slice(0, 200)
}

let requestCounter = 0

/** One assistant turn through the Claude Agent SDK, as a full agent in the project. */
export async function streamClaudeCode(
  run: ChatRun,
  opts: {
    projectPath?: string
    sessionId?: string
    onSession: (id: string) => void
    claudePath: string
  },
  sdk?: AgentSdk
): Promise<void> {
  const { conversationId, messageId, emit, requests } = run
  const agent = sdk ?? (await loadAgentSdk())
  const { projectPath, sessionId } = opts
  // tool_result blocks carry only the id; remember the name from the tool_use
  const toolNames = new Map<string, string>()

  const lastUser = [...run.messages].reverse().find((m) => m.role === 'user')
  if (!lastUser) return
  const history = run.messages.filter((m) => m.role !== 'system')
  const prompt =
    sessionId || history.length <= 1
      ? lastUser.content
      : history.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n')

  const abortController = new AbortController()
  run.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  const canUseTool: CanUseTool = async (toolName, input, { signal, suggestions }) => {
    const request: ToolRequest = {
      id: `perm-${Date.now()}-${++requestCounter}`,
      conversationId,
      kind: 'permission',
      toolName,
      input,
      canAlwaysAllow: (suggestions?.length ?? 0) > 0,
      description: describeClaudeTool(toolName, input, projectPath ?? '')
    }
    const onAbort = () => requests.rejectAll(conversationId, 'cancelled by the user')
    signal.addEventListener('abort', onAbort, { once: true })
    const outcome = await requests.request(request)
    signal.removeEventListener('abort', onAbort)
    if (outcome.type === 'allow') {
      return outcome.always && suggestions?.length
        ? { behavior: 'allow', updatedPermissions: suggestions }
        : { behavior: 'allow' }
    }
    return { behavior: 'deny', message: 'The user declined.' }
  }

  const options: Options = {
    systemPrompt: buildSystemPrompt(run.context, 'claude-code', run.settings.basePrompt || ''),
    model: run.settings.model || 'opus',
    includePartialMessages: true,
    maxTurns: CLAUDE_CODE_MAX_TURNS,
    pathToClaudeCodeExecutable: opts.claudePath,
    permissionMode: 'default',
    settingSources: ['project'],
    canUseTool,
    abortController,
    ...(sessionId ? { resume: sessionId } : {})
  }

  if (projectPath) {
    const executeTinker = agent.tool(
      'execute_tinker',
      EXECUTE_TINKER_DESCRIPTION,
      { code: z.string().describe('PHP code to run (no <?php tag)') },
      async ({ code }) => {
        const outcome = await requests.request({
          id: `run-${Date.now()}-${++requestCounter}`,
          conversationId,
          kind: 'run',
          toolName: 'execute_tinker',
          input: { code },
          canAlwaysAllow: false,
          description: 'Run PHP in Tinker'
        })
        return { content: [{ type: 'text', text: runRequestText(outcome) }] }
      }
    )
    Object.assign(options, {
      cwd: projectPath,
      tools: { type: 'preset', preset: 'claude_code' },
      hooks: {
        PreToolUse: [
          { matcher: 'Read|Edit|Write|MultiEdit|NotebookEdit', hooks: [blacklistHook(projectPath)] }
        ]
      },
      mcpServers: {
        laradebug: agent.createSdkMcpServer({
          name: 'laradebug',
          version: '1.0.0',
          tools: [executeTinker]
        })
      },
      allowedTools: ['mcp__laradebug__execute_tinker']
    })
  } else {
    options.tools = []
  }

  let failed = false
  const fail = (info: ReturnType<typeof claudeCodeError>) => {
    if (failed) return
    failed = true
    emit.streamError({ conversationId, error: info })
  }

  try {
    for await (const message of agent.query({ prompt, options })) {
      if (run.signal.aborted) break
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const msg = message as any
      switch (msg.type) {
        case 'system':
          if (msg.subtype === 'init' && msg.session_id) opts.onSession(msg.session_id)
          break
        case 'stream_event': {
          const event = msg.event
          if (
            event?.type === 'content_block_delta' &&
            event.delta?.type === 'text_delta' &&
            event.delta.text
          ) {
            emit.streamChunk({ conversationId, messageId, delta: event.delta.text, done: false })
          }
          break
        }
        case 'assistant': {
          if (msg.error) fail(claudeCodeError(msg.error))
          for (const block of msg.message?.content ?? []) {
            if (block.type === 'tool_use') {
              toolNames.set(block.id, block.name)
              emit.toolActivity({
                conversationId,
                messageId,
                toolCallId: block.id,
                toolName: block.name,
                phase: 'call',
                input: block.input
              })
            }
          }
          break
        }
        case 'user': {
          const content = msg.message?.content
          if (!Array.isArray(content)) break
          for (const block of content) {
            if (block.type === 'tool_result') {
              emit.toolActivity({
                conversationId,
                messageId,
                toolCallId: block.tool_use_id,
                toolName: toolNames.get(block.tool_use_id) ?? 'tool',
                phase: block.is_error ? 'error' : 'result',
                summary: firstLine(textOf(block.content))
              })
            }
          }
          break
        }
        case 'rate_limit_event': {
          const info = msg.rate_limit_info
          if (info?.status === 'rejected') {
            const at =
              typeof info.resetsAt === 'number'
                ? info.resetsAt < 1e12
                  ? info.resetsAt * 1000
                  : info.resetsAt
                : undefined
            fail(claudeCodeError('rate_limit', { resetsAt: at, rateLimitType: info.rateLimitType }))
          }
          break
        }
        case 'auth_status':
          if (msg.error) fail(claudeCodeError('authentication_failed'))
          break
        case 'result':
          if (msg.subtype === 'success' && !msg.is_error) break
          if (msg.subtype === 'error_max_turns') fail(claudeCodeError('max_turns'))
          else {
            fail(
              claudeCodeError('unknown', {
                detail: (msg.errors ?? []).join('\n') || `Claude Code stopped (${msg.subtype})`
              })
            )
          }
          break
        default:
          break
      }
    }
  } catch (error) {
    if (!run.signal.aborted) {
      logger.error('Claude Code stream failed', error)
      fail(
        claudeCodeError('unknown', {
          detail: error instanceof Error ? error.message : String(error)
        })
      )
    }
  }

  if (!failed) emit.streamChunk({ conversationId, messageId, delta: '', done: true })
}

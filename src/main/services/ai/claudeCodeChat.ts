import { z } from 'zod'
import { readFile } from 'fs/promises'
import { join, relative } from 'path'
import { randomUUID } from 'crypto'
import type { AIMessage, ToolRequest } from '../../../shared/types'
import type { ChatRun } from './events'
import { claudeCodeError, CLAUDE_CODE_MAX_TURNS } from './errors'
import {
  isBlacklisted,
  withinProject,
  runRequestText,
  createDatabaseTools,
  EXECUTE_TINKER_DESCRIPTION
} from './projectTools'
import { buildSystemPrompt } from './systemPrompt'
import { binaryParts, renderUserMessage } from './attachments'
import { CANCELLED_TEXT, isDeclinedText, STAGED_TEXT } from './runSummary'
import { logger } from '../LoggerService'

type Sdk = typeof import('@anthropic-ai/claude-agent-sdk')
export type AgentSdk = Pick<Sdk, 'query' | 'createSdkMcpServer' | 'tool'>
type HookCallback = import('@anthropic-ai/claude-agent-sdk').HookCallback
type CanUseTool = import('@anthropic-ai/claude-agent-sdk').CanUseTool
type Options = import('@anthropic-ai/claude-agent-sdk').Options
type SDKUserMessage = import('@anthropic-ai/claude-agent-sdk').SDKUserMessage

let sdkPromise: Promise<AgentSdk> | null = null
/** ESM-only package, so it is loaded on first use. */
export function loadAgentSdk(): Promise<AgentSdk> {
  if (!sdkPromise) sdkPromise = import('@anthropic-ai/claude-agent-sdk')
  return sdkPromise
}

const FILE_TOOLS = new Set(['Read', 'Edit', 'Write', 'MultiEdit', 'NotebookEdit'])
const SEARCH_TOOLS = new Set(['Grep', 'Glob'])

function fileOf(input: Record<string, unknown>): string | null {
  const p = input.file_path ?? input.notebook_path
  return typeof p === 'string' ? p : null
}

/** The words of a shell command, without quotes, so file names can be checked. */
function commandWords(command: string): string[] {
  return command.split(/\s+/).map((w) => w.replace(/^['"]+|['"]+$/g, ''))
}

/**
 * Denies the same secret files `read_file` refuses, and anything outside the
 * project: file tools by path, Grep/Glob by their path and pattern, and Bash
 * by the file names in the command (read-only commands never prompt).
 * `blocked` collects the ids of the calls it refused, for the activity row.
 */
export function blacklistHook(projectPath: string, blocked?: Set<string>): HookCallback {
  return async (input, toolUseID) => {
    if (input.hook_event_name !== 'PreToolUse') return {}
    const tool = input.tool_name
    const args = (input.tool_input ?? {}) as Record<string, unknown>
    const deny = (reason: string) => {
      if (toolUseID) blocked?.add(toolUseID)
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse' as const,
          permissionDecision: 'deny' as const,
          permissionDecisionReason: reason
        }
      }
    }
    const checkPath = (file: string) => {
      if (isBlacklisted(file)) {
        return deny(`Laradebug blocks access to ${relative(projectPath, file) || file}`)
      }
      if (!withinProject(projectPath, file)) {
        return deny('Laradebug only allows files inside the project')
      }
      return null
    }

    if (FILE_TOOLS.has(tool)) {
      const file = fileOf(args)
      return (file && checkPath(file)) || {}
    }
    if (SEARCH_TOOLS.has(tool)) {
      const path = typeof args.path === 'string' ? args.path : null
      const pattern = typeof args.pattern === 'string' ? args.pattern : ''
      if (path) {
        const denied = checkPath(path)
        if (denied) return denied
      }
      if (tool === 'Glob' && isBlacklisted(pattern)) {
        return deny('Laradebug blocks searching for secret files')
      }
      return {}
    }
    if (tool === 'Bash' && typeof args.command === 'string') {
      const secret = commandWords(args.command).find((w) => isBlacklisted(w))
      if (secret) return deny(`Laradebug blocks access to ${secret}`)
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

const CLAUDE_MD_CAP = 16 * 1024

/**
 * The project's own instructions. Read here rather than through
 * settingSources, which would also run the repo's hooks and honour its
 * allow rules without the trust prompt the CLI shows.
 */
async function projectInstructions(projectPath: string): Promise<string> {
  try {
    const text = await readFile(join(projectPath, 'CLAUDE.md'), 'utf-8')
    if (!text.trim()) return ''
    const body =
      text.length > CLAUDE_MD_CAP ? `${text.slice(0, CLAUDE_MD_CAP)}\n… (truncated)` : text
    return `\n## Project instructions (CLAUDE.md)\n${body}\n`
  } catch {
    return ''
  }
}

/** One assistant turn through the Claude Agent SDK, as a full agent in the project. */
/**
 * What Claude Code is sent: the last user message (a resumed session has the rest), or the thread
 * as a transcript when there is no session yet. Images and PDFs of the last message make it one
 * SDK user message with image and document blocks after the text; otherwise a string, as before.
 */
function withoutBytes(m: AIMessage): AIMessage {
  if (!binaryParts(m).length) return m
  return {
    ...m,
    attachments: m.attachments!.map((a) =>
      a.kind === 'image' || a.kind === 'pdf' ? { ...a, data: undefined } : a
    )
  }
}

export function buildPrompt(
  messages: AIMessage[],
  sessionId: string | null | undefined
): string | AsyncIterable<SDKUserMessage> | null {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')
  if (!lastUser) return null
  const history = messages.filter((m) => m.role !== 'system')
  // Each user turn carries its context block, so a resumed session's model remembers earlier runs
  const text =
    sessionId || history.length <= 1
      ? renderUserMessage(lastUser)
      : history
          .map((m) =>
            m.role === 'user'
              ? // only the last message's files are sent; earlier ones read as unseen lines
                `User: ${renderUserMessage(m === lastUser ? m : withoutBytes(m))}`
              : `Assistant: ${m.content}`
          )
          .join('\n\n')
  const files = binaryParts(lastUser)
  if (!files.length) return text
  const message: SDKUserMessage = {
    type: 'user',
    parent_tool_use_id: null,
    message: {
      role: 'user',
      content: [
        { type: 'text', text },
        ...files.map((f) =>
          f.kind === 'image'
            ? {
                type: 'image' as const,
                source: { type: 'base64' as const, media_type: f.mediaType, data: f.data! }
              }
            : {
                type: 'document' as const,
                source: {
                  type: 'base64' as const,
                  media_type: 'application/pdf' as const,
                  data: f.data!
                }
              }
        )
      ]
    }
  }
  return (async function* () {
    yield message
  })()
}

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
  // Calls the user denied and calls the hook blocked, so their result rows say so
  const denied = new Set<string>()
  // Calls Stop cut off: they read as stopped, not as denied
  const cancelled = new Set<string>()
  const blocked = new Set<string>()
  let usage: { tokens: number } | undefined

  const prompt = buildPrompt(run.messages, sessionId)
  if (prompt === null) return

  const abortController = new AbortController()
  run.signal.addEventListener('abort', () => abortController.abort(), { once: true })

  const canUseTool: CanUseTool = async (toolName, input, { signal, suggestions, toolUseID }) => {
    // Asked after Stop: nothing to show the user
    if (signal.aborted || run.signal.aborted) {
      cancelled.add(toolUseID)
      return { behavior: 'deny', message: 'The user declined.' }
    }
    const request: ToolRequest = {
      id: `perm-${Date.now()}-${++requestCounter}`,
      conversationId,
      kind: 'permission',
      toolName,
      input,
      canAlwaysAllow: (suggestions?.length ?? 0) > 0,
      description: describeClaudeTool(toolName, input, projectPath ?? ''),
      projectPath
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
    ;(outcome.type === 'cancelled' ? cancelled : denied).add(toolUseID)
    return {
      behavior: 'deny',
      message: outcome.type === 'deny' && outcome.message ? outcome.message : 'The user declined.'
    }
  }

  const options: Options = {
    systemPrompt:
      buildSystemPrompt('claude-code', run.settings.basePrompt || '') +
      (projectPath ? await projectInstructions(projectPath) : ''),
    model: run.settings.model || 'opus',
    includePartialMessages: true,
    maxTurns: CLAUDE_CODE_MAX_TURNS,
    pathToClaudeCodeExecutable: opts.claudePath,
    permissionMode: 'default',
    // Nothing from ~/.claude or the repo's .claude/ loads: no hooks, no allow rules
    settingSources: [],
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
          description: 'Run PHP in Tinker',
          projectPath
        })
        return { content: [{ type: 'text', text: runRequestText(outcome) }] }
      }
    )
    // The database read tools, when the run carries the drawer's connection: the same handlers as
    // the Vercel path, wrapped as MCP tools
    const databaseTools = Object.entries(createDatabaseTools(run)).map(([name, tool]) =>
      agent.tool(
        name,
        tool.description ?? '',
        (tool.inputSchema as z.ZodObject<z.ZodRawShape>).shape,
        async (input: Record<string, unknown>) => {
          try {
            const text = await tool.execute!(input as never, {
              toolCallId: `${name}-${randomUUID()}`,
              messages: []
            })
            return { content: [{ type: 'text', text: String(text) }] }
          } catch (error) {
            return {
              content: [
                { type: 'text', text: error instanceof Error ? error.message : String(error) }
              ],
              isError: true
            }
          }
        }
      )
    )
    Object.assign(options, {
      cwd: projectPath,
      tools: { type: 'preset', preset: 'claude_code' },
      // No matcher: the hook sees every tool and decides for itself
      hooks: { PreToolUse: [{ hooks: [blacklistHook(projectPath, blocked)] }] },
      mcpServers: {
        laradebug: agent.createSdkMcpServer({
          name: 'laradebug',
          version: '1.0.0',
          tools: [executeTinker, ...databaseTools]
        })
      },
      allowedTools: [
        'mcp__laradebug__execute_tinker',
        ...databaseTools.map((t) => `mcp__laradebug__${t.name}`)
      ]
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
      // Work done inside a subagent (Task) reports back through its own tool result
      if (msg.parent_tool_use_id) continue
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
              const id = block.tool_use_id
              const text = textOf(block.content)
              // The MCP run tool has no id of its own: a declined run is known by what it said
              const outcome =
                text === STAGED_TEXT
                  ? 'staged'
                  : cancelled.has(id) || text === CANCELLED_TEXT
                    ? 'cancelled'
                    : denied.has(id) || isDeclinedText(text)
                      ? 'denied'
                      : blocked.has(id)
                        ? 'blocked'
                        : block.is_error
                          ? 'error'
                          : 'ok'
              emit.toolActivity({
                conversationId,
                messageId,
                toolCallId: id,
                toolName: toolNames.get(id) ?? 'tool',
                phase: outcome === 'error' ? 'error' : 'result',
                summary: firstLine(text),
                outcome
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
        case 'result': {
          const u = msg.usage
          if (u && typeof u.input_tokens === 'number') {
            usage = {
              tokens:
                u.input_tokens +
                (u.output_tokens ?? 0) +
                (u.cache_read_input_tokens ?? 0) +
                (u.cache_creation_input_tokens ?? 0)
            }
          }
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
        }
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

  // Stopped: the renderer has already moved on, and a late done would end its next turn
  if (run.signal.aborted) return
  if (!failed) {
    emit.streamChunk({
      conversationId,
      messageId,
      delta: '',
      done: true,
      ...(usage ? { usage } : {})
    })
  }
}

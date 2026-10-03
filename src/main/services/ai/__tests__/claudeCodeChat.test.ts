import { describe, it, expect, vi } from 'vitest'
import {
  streamClaudeCode,
  blacklistHook,
  describeClaudeTool,
  type AgentSdk
} from '../claudeCodeChat'
import { ToolRequests } from '../toolRequests'
import type { ChatRun } from '../events'
import type {
  AISettings,
  AIStreamChunk,
  AIStreamErrorEvent,
  ToolActivityEvent
} from '../../../../shared/types'
import { createMockExecutionResult } from '../../__tests__/testUtils'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyRecord = Record<string, any>

const settings: AISettings = {
  enabled: true,
  provider: 'claude-code',
  model: 'opus',
  ollamaBaseUrl: '',
  basePrompt: '',
  autocomplete: { enabled: false, triggerDelay: 0, contextLines: 0, model: '', maxTokens: 0 },
  claudeCodePermissions: {
    modalShown: true,
    status: { documents: 'granted', downloads: 'granted', desktop: 'granted', pictures: 'granted' }
  }
}

function harness(messages: AnyRecord[]) {
  const chunks: AIStreamChunk[] = []
  const activity: ToolActivityEvent[] = []
  const errors: AIStreamErrorEvent[] = []
  const requests = new ToolRequests()
  const controller = new AbortController()
  let captured: AnyRecord = {}
  const sdk: AgentSdk = {
    query: ((params: AnyRecord) => {
      captured = params
      async function* gen() {
        for (const m of messages) yield m
      }
      return gen()
    }) as unknown as AgentSdk['query'],
    createSdkMcpServer: ((o: AnyRecord) => ({
      type: 'sdk',
      name: o.name,
      instance: {},
      tools: o.tools
    })) as unknown as AgentSdk['createSdkMcpServer'],
    tool: ((name: string, description: string, inputSchema: unknown, handler: unknown) => ({
      name,
      description,
      inputSchema,
      handler
    })) as unknown as AgentSdk['tool']
  }
  const run: ChatRun = {
    conversationId: 'c1',
    messageId: 'm1',
    messages: [{ id: 'u1', role: 'user', content: 'hello', timestamp: '' }],
    settings,
    signal: controller.signal,
    requests,
    emit: {
      streamChunk: (c) => chunks.push(c),
      toolActivity: (a) => activity.push(a),
      streamError: (e) => errors.push(e)
    }
  }
  const onSession = vi.fn()
  const startWith = (opts: { projectPath?: string; sessionId?: string }) =>
    streamClaudeCode(run, { ...opts, onSession, claudePath: '/usr/local/bin/claude' }, sdk)
  const start = () => startWith({ projectPath: '/proj' })
  return {
    run,
    sdk,
    start,
    startWith,
    chunks,
    activity,
    errors,
    requests,
    controller,
    onSession,
    options: () => captured.options as AnyRecord,
    prompt: () => captured.prompt
  }
}

const init = { type: 'system', subtype: 'init', session_id: 'sess-1' }
const ok = { type: 'result', subtype: 'success', is_error: false, result: 'done', errors: [] }
const delta = (text: string) => ({
  type: 'stream_event',
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text } }
})

describe('streamClaudeCode', () => {
  it('passes cwd, the tool preset, project settings and the MCP tool', async () => {
    const h = harness([init, delta('hi'), ok])
    await h.start()
    const o = h.options()
    expect(o.cwd).toBe('/proj')
    expect(o.tools).toEqual({ type: 'preset', preset: 'claude_code' })
    expect(o.settingSources).toEqual(['project'])
    expect(o.permissionMode).toBe('default')
    expect(o.maxTurns).toBe(30)
    expect(o.allowedTools).toEqual(['mcp__laradebug__execute_tinker'])
    expect(o.mcpServers.laradebug.tools[0].name).toBe('execute_tinker')
    expect(o.pathToClaudeCodeExecutable).toBe('/usr/local/bin/claude')
    expect(o.abortController).toBeInstanceOf(AbortController)
    expect(h.onSession).toHaveBeenCalledWith('sess-1')
    expect(h.chunks.map((c) => c.delta).join('')).toBe('hi')
    expect(h.chunks.at(-1)?.done).toBe(true)
  })

  it('runs as a plain chat without a project', async () => {
    const h = harness([init, ok])
    await h.startWith({})
    const o = h.options()
    expect(o.tools).toEqual([])
    expect(o.cwd).toBeUndefined()
    expect(o.mcpServers).toBeUndefined()
    expect(o.hooks).toBeUndefined()
  })

  it('shows tool_use and tool_result as activity keyed by id', async () => {
    const h = harness([
      init,
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'tu1', name: 'Read', input: { file_path: '/proj/a.php' } }
          ]
        }
      },
      {
        type: 'user',
        message: { content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'line1\nline2' }] }
      },
      {
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', id: 'tu2', name: 'Bash', input: { command: 'ls' } }]
        }
      },
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'tu2',
              content: [{ type: 'text', text: 'boom' }],
              is_error: true
            }
          ]
        }
      },
      ok
    ])
    await h.start()
    expect(h.activity.map((a) => [a.toolCallId, a.toolName, a.phase, a.summary])).toEqual([
      ['tu1', 'Read', 'call', undefined],
      ['tu1', 'Read', 'result', 'line1'],
      ['tu2', 'Bash', 'call', undefined],
      ['tu2', 'Bash', 'error', 'boom']
    ])
  })

  it('asks the user through canUseTool and honours allow, always and deny', async () => {
    const h = harness([init, ok])
    await h.start()
    const canUseTool = h.options().canUseTool
    const seen: AnyRecord[] = []
    h.requests.on('request', (r) => seen.push(r))
    const suggestions = [
      { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'session' }
    ]

    const p1 = canUseTool(
      'Bash',
      { command: 'ls' },
      { signal: new AbortController().signal, suggestions }
    )
    await vi.waitFor(() => expect(seen.length).toBe(1))
    expect(seen[0]).toMatchObject({
      kind: 'permission',
      toolName: 'Bash',
      canAlwaysAllow: true,
      description: 'Run a command'
    })
    h.requests.answer(seen[0].id, { behavior: 'allow' })
    expect(await p1).toEqual({ behavior: 'allow' })

    const p2 = canUseTool(
      'Bash',
      { command: 'ls' },
      { signal: new AbortController().signal, suggestions }
    )
    await vi.waitFor(() => expect(seen.length).toBe(2))
    h.requests.answer(seen[1].id, { behavior: 'allow', always: true })
    expect(await p2).toEqual({ behavior: 'allow', updatedPermissions: suggestions })

    const p3 = canUseTool(
      'Edit',
      { file_path: '/proj/a.php', old_string: 'a', new_string: 'b' },
      { signal: new AbortController().signal, suggestions: [] }
    )
    await vi.waitFor(() => expect(seen.length).toBe(3))
    expect(seen[2]).toMatchObject({ canAlwaysAllow: false, description: 'Edit a.php' })
    h.requests.answer(seen[2].id, { behavior: 'deny' })
    expect(await p3).toEqual({ behavior: 'deny', message: 'The user declined.' })
  })

  it('denies when the user stops while a permission is pending', async () => {
    const h = harness([init, ok])
    await h.start()
    const canUseTool = h.options().canUseTool
    const seen: AnyRecord[] = []
    h.requests.on('request', (r) => seen.push(r))
    const p = canUseTool(
      'Bash',
      { command: 'ls' },
      { signal: new AbortController().signal, suggestions: [] }
    )
    await vi.waitFor(() => expect(seen.length).toBe(1))
    h.requests.rejectAll('c1', 'cancelled by the user')
    expect(await p).toEqual({ behavior: 'deny', message: 'The user declined.' })
  })

  it('runs execute_tinker through a run request', async () => {
    const h = harness([init, ok])
    await h.start()
    const tool = h.options().mcpServers.laradebug.tools[0]
    const seen: AnyRecord[] = []
    h.requests.on('request', (r) => seen.push(r))
    const p = tool.handler({ code: '1 + 1' }, {})
    await vi.waitFor(() => expect(seen.length).toBe(1))
    expect(seen[0]).toMatchObject({
      kind: 'run',
      toolName: 'execute_tinker',
      input: { code: '1 + 1' }
    })
    h.requests.resolveRun(seen[0].id, createMockExecutionResult({ status: 'ok', executionTime: 3 }))
    expect(await p).toEqual({
      content: [{ type: 'text', text: expect.stringMatching(/^Status: ok \(3 ms\)/) }]
    })
  })

  it('reports auth, rate limit and result errors', async () => {
    const auth = harness([
      init,
      { type: 'assistant', error: 'authentication_failed', message: { content: [] } },
      { type: 'result', subtype: 'error_during_execution', is_error: true, errors: ['auth'] }
    ])
    await auth.start()
    expect(auth.errors[0].error).toMatchObject({
      kind: 'auth',
      message: 'Claude Code is not logged in.'
    })
    expect(auth.errors.length).toBe(1)
    expect(auth.chunks.some((c) => c.done)).toBe(false)

    const rate = harness([
      init,
      {
        type: 'rate_limit_event',
        rate_limit_info: { status: 'rejected', resetsAt: 1_800_000_000, rateLimitType: 'five_hour' }
      },
      ok
    ])
    await rate.start()
    expect(rate.errors[0].error.kind).toBe('rate-limit')
    expect(rate.errors[0].error.resetsAt).toBe(1_800_000_000_000)

    const turns = harness([
      init,
      { type: 'result', subtype: 'error_max_turns', is_error: true, errors: [] }
    ])
    await turns.start()
    expect(turns.errors[0].error).toMatchObject({
      kind: 'limit',
      message: 'Stopped after 30 turns.'
    })

    const generic = harness([
      init,
      {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        errors: ['boom', 'bang']
      }
    ])
    await generic.start()
    expect(generic.errors[0].error).toMatchObject({ kind: 'unknown', message: 'boom\nbang' })
  })

  it('resumes a session with only the last message, and replays history on a first turn', async () => {
    const history = [
      { id: '1', role: 'user' as const, content: 'first', timestamp: '' },
      { id: '2', role: 'assistant' as const, content: 'reply', timestamp: '' },
      { id: '3', role: 'user' as const, content: 'second', timestamp: '' }
    ]
    const resumed = harness([init, ok])
    resumed.run.messages = history
    await resumed.startWith({ projectPath: '/proj', sessionId: 'sess-0' })
    expect(resumed.options().resume).toBe('sess-0')
    expect(resumed.prompt()).toBe('second')

    const fresh = harness([init, ok])
    fresh.run.messages = history
    await fresh.startWith({ projectPath: '/proj' })
    expect(fresh.options().resume).toBeUndefined()
    expect(fresh.prompt()).toBe('User: first\n\nAssistant: reply\n\nUser: second')
  })
})

describe('blacklistHook', () => {
  const hook = blacklistHook('/proj')
  const call = (tool_name: string, tool_input: AnyRecord) =>
    hook(
      {
        hook_event_name: 'PreToolUse',
        tool_name,
        tool_input,
        tool_use_id: 't',
        session_id: 's',
        transcript_path: '',
        cwd: '/proj'
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any,
      't',
      { signal: new AbortController().signal }
    )

  it('denies secret files and paths outside the project', async () => {
    expect(await call('Read', { file_path: '/proj/.env' })).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: 'Laradebug blocks access to .env'
      }
    })
    expect(
      await call('Edit', { file_path: '/etc/hosts', old_string: 'a', new_string: 'b' })
    ).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
  })

  it('lets ordinary project files through', async () => {
    expect(await call('Read', { file_path: '/proj/app/Models/User.php' })).toEqual({})
    expect(await call('Bash', { command: 'ls' })).toEqual({})
  })
})

describe('describeClaudeTool', () => {
  it('names the action and the file relative to the project', () => {
    expect(
      describeClaudeTool('Bash', { command: 'npm test', description: 'Run tests' }, '/proj')
    ).toBe('Run a command')
    expect(describeClaudeTool('Edit', { file_path: '/proj/app/Models/User.php' }, '/proj')).toBe(
      'Edit app/Models/User.php'
    )
    expect(describeClaudeTool('Write', { file_path: '/proj/new.php' }, '/proj')).toBe(
      'Write new.php'
    )
    expect(describeClaudeTool('MultiEdit', { file_path: '/proj/a.php' }, '/proj')).toBe(
      'Edit a.php'
    )
    expect(describeClaudeTool('WebFetch', { url: 'https://x.test' }, '/proj')).toBe(
      'Fetch https://x.test'
    )
    expect(describeClaudeTool('WebSearch', { query: 'laravel' }, '/proj')).toBe(
      'Search the web for "laravel"'
    )
    expect(describeClaudeTool('Task', {}, '/proj')).toBe('Use Task')
  })
})

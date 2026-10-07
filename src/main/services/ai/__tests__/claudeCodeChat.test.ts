import { describe, it, expect, vi } from 'vitest'
import {
  streamClaudeCode,
  blacklistHook,
  describeClaudeTool,
  type AgentSdk
} from '../claudeCodeChat'
import { ToolRequests } from '../toolRequests'
import { STAGED_TEXT } from '../runSummary'
import type { ChatRun } from '../events'
import type {
  AISettings,
  AIStreamChunk,
  AIStreamErrorEvent,
  ToolActivityEvent
} from '../../../../shared/types'
import { createMockExecutionResult } from '../../__tests__/testUtils'
import { mkdtempSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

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

function harness(messages: Array<AnyRecord | (() => void | Promise<unknown>)>) {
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
        for (const m of messages) {
          if (typeof m === 'function') await m()
          else yield m
        }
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
    expect(o.settingSources).toEqual([])
    expect(o.permissionMode).toBe('default')
    expect(o.maxTurns).toBe(30)
    expect(o.allowedTools).toEqual(['mcp__laradebug__execute_tinker'])
    expect(o.hooks.PreToolUse[0].matcher).toBeUndefined()
    expect(o.mcpServers.laradebug.tools[0].name).toBe('execute_tinker')
    expect(o.pathToClaudeCodeExecutable).toBe('/usr/local/bin/claude')
    expect(o.abortController).toBeInstanceOf(AbortController)
    expect(h.onSession).toHaveBeenCalledWith('sess-1')
    expect(h.chunks.map((c) => c.delta).join('')).toBe('hi')
    expect(h.chunks.at(-1)?.done).toBe(true)
  })

  it('registers the database tools on the MCP server only when the run has a database', async () => {
    const h = harness([init, ok])
    await h.start()
    expect(h.options().mcpServers.laradebug.tools.map((t: { name: string }) => t.name)).toEqual([
      'execute_tinker'
    ])
    const h2 = harness([init, ok])
    h2.run.database = { projectPath: '/proj' }
    h2.run.db = { describe: vi.fn(), query: vi.fn() } as never
    await h2.start()
    expect(h2.options().mcpServers.laradebug.tools.map((t: { name: string }) => t.name)).toEqual([
      'execute_tinker',
      'database_describe',
      'database_query',
      'database_write'
    ])
    // the write tool waits on its own card, so it may be listed: nothing runs before the user answers
    expect(h2.options().allowedTools).toEqual([
      'mcp__laradebug__execute_tinker',
      'mcp__laradebug__database_describe',
      'mcp__laradebug__database_query',
      'mcp__laradebug__database_write'
    ])
  })

  it('reads the project CLAUDE.md into the prompt instead of loading project settings', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ld-cc-'))
    writeFileSync(join(dir, 'CLAUDE.md'), '# House rules\nAlways use enums.\n')
    const h = harness([init, ok])
    await h.startWith({ projectPath: dir })
    const o = h.options()
    expect(o.settingSources).toEqual([])
    expect(o.systemPrompt).toContain('## Project instructions (CLAUDE.md)')
    expect(o.systemPrompt).toContain('Always use enums.')

    const bare = harness([init, ok])
    await bare.startWith({ projectPath: mkdtempSync(join(tmpdir(), 'ld-cc-')) })
    expect(bare.options().systemPrompt).not.toContain('Project instructions')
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

  it('marks a result denied by the user, blocked by the hook, a declined run, an error, or ok, with usage on done', async () => {
    const tu = (id: string, name: string, input: AnyRecord) => ({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name, input }] }
    })
    const tr = (id: string, content: unknown, is_error = false) => ({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] }
    })
    const h = harness([
      init,
      tu('tu1', 'Bash', { command: 'rm x' }),
      () => {
        // the SDK asked and the user said no
        h.requests.once('request', (r) => h.requests.answer(r.id, { behavior: 'deny' }))
        return h
          .options()
          .canUseTool(
            'Bash',
            { command: 'rm x' },
            { signal: new AbortController().signal, suggestions: [], toolUseID: 'tu1' }
          )
      },
      tr('tu1', 'The user declined.', true),
      tu('tu2', 'Read', { file_path: '/proj/.env' }),
      () =>
        h.options().hooks.PreToolUse[0].hooks[0](
          {
            hook_event_name: 'PreToolUse',
            tool_name: 'Read',
            tool_input: { file_path: '/proj/.env' },
            tool_use_id: 'tu2',
            session_id: 's',
            transcript_path: '',
            cwd: '/proj'
          },
          'tu2',
          { signal: new AbortController().signal }
        ),
      tr('tu2', 'blocked', true),
      tu('tu3', 'mcp__laradebug__execute_tinker', { code: '1' }),
      tr('tu3', [{ type: 'text', text: 'The user declined to run this code.' }]),
      tu('tu4', 'Grep', { pattern: 'x' }),
      tr('tu4', 'boom', true),
      tu('tu5', 'Read', { file_path: '/proj/a.php' }),
      tr('tu5', 'ok'),
      {
        ...ok,
        usage: {
          input_tokens: 4000,
          output_tokens: 100,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0
        }
      }
    ])
    await h.start()
    const settled = h.activity.filter((a) => a.phase !== 'call')
    expect(settled.map((a) => [a.toolCallId, a.phase, a.outcome])).toEqual([
      ['tu1', 'result', 'denied'],
      ['tu2', 'result', 'blocked'],
      ['tu3', 'result', 'denied'],
      ['tu4', 'error', 'error'],
      ['tu5', 'result', 'ok']
    ])
    expect(h.chunks.at(-1)).toMatchObject({ done: true, usage: { tokens: 4100 } })
  })

  it('a run stopped by the user reads as stopped, not denied', async () => {
    const tu = (id: string, name: string, input: AnyRecord) => ({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id, name, input }] }
    })
    const tr = (id: string, content: unknown, is_error = false) => ({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] }
    })
    const h = harness([
      init,
      tu('tu1', 'mcp__laradebug__execute_tinker', { code: 'sleep(9)' }),
      tr('tu1', [{ type: 'text', text: 'The run was cancelled by the user.' }]),
      tu('tu2', 'Bash', { command: 'ls' }),
      () => {
        // Stop while the permission card is up
        const ctl = new AbortController()
        h.requests.once('request', () => ctl.abort())
        return h
          .options()
          .canUseTool(
            'Bash',
            { command: 'ls' },
            { signal: ctl.signal, suggestions: [], toolUseID: 'tu2' }
          )
      },
      tr('tu2', 'The user declined.', true),
      ok
    ])
    await h.start()
    const settled = h.activity.filter((a) => a.phase !== 'call')
    expect(settled.map((a) => [a.toolCallId, a.outcome])).toEqual([
      ['tu1', 'cancelled'],
      ['tu2', 'cancelled']
    ])
  })

  it('gives each database tool call its own request id and reports a thrown tool as an error result', async () => {
    const h = harness([init, ok])
    h.run.database = { projectPath: '/proj' }
    h.run.db = {
      describe: vi.fn(async () => ({
        table: 't',
        columns: [],
        foreignKeys: [],
        rowCount: 0,
        timestamps: []
      })),
      query: vi.fn(),
      dryRun: vi.fn(async () => ({ affected: 1, ms: 1, notDryRun: null })),
      affecting: vi.fn(async () => {
        throw new Error('boom')
      }),
      environment: vi.fn(async () => ({
        assessment: { name: 'local', production: false, reasons: [] },
        allowWrites: false
      }))
    } as never
    await h.start()
    const tool = h
      .options()
      .mcpServers.laradebug.tools.find((t: { name: string }) => t.name === 'database_write')
    const seen: string[] = []
    h.requests.on('request', (r: { id: string }) => {
      seen.push(r.id)
      h.requests.answer(r.id, { behavior: 'commit' })
    })
    const [a, b] = await Promise.all([
      tool.handler({ sql: 'delete from t where id = 1' }),
      tool.handler({ sql: 'delete from t where id = 2' })
    ])
    expect(new Set(seen).size).toBe(2)
    expect(a.isError).toBe(true)
    expect(a.content[0].text).toContain('boom')
    expect(b.isError).toBe(true)
  })

  it('marks a write staged in the grid as staged', async () => {
    const h = harness([
      init,
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'w1',
              name: 'mcp__laradebug__database_write',
              input: { sql: 'x' }
            }
          ]
        }
      },
      {
        type: 'user',
        message: {
          content: [
            {
              type: 'tool_result',
              tool_use_id: 'w1',
              content: [{ type: 'text', text: STAGED_TEXT }]
            }
          ]
        }
      },
      ok
    ])
    await h.start()
    expect(h.activity.find((a) => a.phase !== 'call')?.outcome).toBe('staged')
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

  it('denies at once, without a card, when asked after Stop', async () => {
    const h = harness([init, ok])
    await h.start()
    const canUseTool = h.options().canUseTool
    const seen: AnyRecord[] = []
    h.requests.on('request', (r) => seen.push(r))

    const aborted = new AbortController()
    aborted.abort()
    expect(
      await canUseTool('Bash', { command: 'ls' }, { signal: aborted.signal, suggestions: [] })
    ).toEqual({
      behavior: 'deny',
      message: 'The user declined.'
    })

    h.controller.abort()
    expect(
      await canUseTool(
        'Bash',
        { command: 'ls' },
        { signal: new AbortController().signal, suggestions: [] }
      )
    ).toEqual({ behavior: 'deny', message: 'The user declined.' })
    expect(seen).toEqual([])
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

  it('stops streaming and sends no done once the user stopped the turn', async () => {
    let abort: () => void = () => {}
    const h = harness([init, delta('before'), () => abort(), delta('after'), ok])
    abort = () => h.controller.abort()

    await h.start()

    expect(h.chunks.map((c) => c.delta)).toEqual(['before'])
    expect(h.chunks.some((c) => c.done)).toBe(false)
    expect(h.errors).toEqual([])
  })

  it('keeps subagent text and tools out of the main reply', async () => {
    const h = harness([
      init,
      { ...delta('main '), parent_tool_use_id: null },
      { ...delta('nested'), parent_tool_use_id: 'task-1' },
      {
        type: 'assistant',
        parent_tool_use_id: 'task-1',
        message: { content: [{ type: 'tool_use', id: 'tu9', name: 'Read', input: {} }] }
      },
      {
        type: 'user',
        parent_tool_use_id: 'task-1',
        message: { content: [{ type: 'tool_result', tool_use_id: 'tu9', content: 'x' }] }
      },
      ok
    ])
    await h.start()
    expect(h.chunks.map((c) => c.delta)).toEqual(['main ', ''])
    expect(h.activity).toEqual([])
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

  it('denies Grep and Glob aimed at secret files or outside the project', async () => {
    expect(await call('Grep', { pattern: '.', path: '/proj/.env' })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
    expect(await call('Grep', { pattern: 'x', path: '/Users/me/.aws' })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
    expect(await call('Glob', { pattern: '**/*.pem', path: '/proj' })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
    expect(await call('Grep', { pattern: 'User', path: '/proj/app' })).toEqual({})
    expect(await call('Glob', { pattern: '**/*.php' })).toEqual({})
  })

  it('denies shell commands that name a secret file', async () => {
    expect(await call('Bash', { command: 'cat .env' })).toMatchObject({
      hookSpecificOutput: { permissionDecision: 'deny' }
    })
    expect(
      await call('Bash', { command: "sed -n 1p '/proj/storage/oauth-private.key'" })
    ).toMatchObject({ hookSpecificOutput: { permissionDecision: 'deny' } })
    expect(await call('Bash', { command: 'ls -la' })).toEqual({})
    expect(await call('Bash', { command: 'php artisan key:generate' })).toEqual({})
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

  it('renders a user message with its attachments as a context block and keeps the system prompt static', async () => {
    const h = harness([init, ok])
    h.run.messages = [
      {
        id: '1',
        role: 'user',
        content: 'why?',
        timestamp: '',
        attachments: [{ kind: 'code', text: '$a = 1;', lines: 1, hash: 'h' }]
      }
    ]
    await h.startWith({ projectPath: '/proj' })
    expect(h.prompt()).toMatch(/^<context>[\s\S]*\$a = 1;[\s\S]*<\/context>\n\nwhy\?$/)
    expect(h.options().systemPrompt).not.toContain('Current Context')
    expect(h.options().systemPrompt).toContain('[query 1]')
  })
})

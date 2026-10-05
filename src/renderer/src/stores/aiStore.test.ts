import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useAIStore } from './aiStore'
import { useProjectStore } from './projectStore'
import type {
  AIStreamChunk,
  AIStreamErrorEvent,
  ToolActivityEvent,
  ToolRequest
} from '@shared/types'

type Handler<T> = (payload: T) => void
const listeners: {
  chunk?: Handler<AIStreamChunk>
  error?: Handler<AIStreamErrorEvent>
  request?: Handler<ToolRequest>
  withdrawn?: Handler<{ id: string; conversationId: string; reason: string }>
  activity?: Handler<ToolActivityEvent>
} = {}
const cleared: string[] = []
const api = {
  aiClearConversation: vi.fn(async (id: string) => {
    cleared.push(id)
  }),
  onAIStreamChunk: vi.fn((cb: Handler<AIStreamChunk>) => {
    listeners.chunk = cb
    return () => {}
  }),
  onAIStreamError: vi.fn((cb: Handler<AIStreamErrorEvent>) => {
    listeners.error = cb
    return () => {}
  }),
  onAIToolRequest: vi.fn((cb: Handler<ToolRequest>) => {
    listeners.request = cb
    return () => {}
  }),
  onAIToolActivity: vi.fn((cb: Handler<ToolActivityEvent>) => {
    listeners.activity = cb
    return () => {}
  }),
  onAIToolRequestWithdrawn: vi.fn(
    (cb: Handler<{ id: string; conversationId: string; reason: string }>) => {
      listeners.withdrawn = cb
      return () => {}
    }
  )
}

function activity(overrides: Partial<ToolActivityEvent>): ToolActivityEvent {
  return {
    conversationId: 'c',
    messageId: 'm',
    toolCallId: 'a',
    toolName: 'read_file',
    phase: 'call',
    ...overrides
  }
}

describe('aiStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
  })

  it('registers the IPC listeners once', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.ensureListeners()
    expect(api.onAIStreamChunk).toHaveBeenCalledTimes(1)
  })

  it('keeps one activity row per tool call id', () => {
    const store = useAIStore()
    store.conversationId = 'c'
    store.applyActivity(activity({ toolCallId: 'a' }))
    store.applyActivity(activity({ toolCallId: 'b' }))
    store.applyActivity(activity({ toolCallId: 'b', phase: 'result', summary: '2 lines' }))
    store.applyActivity(activity({ toolCallId: 'a', phase: 'error', summary: 'denied' }))

    expect(store.streamingActivity).toEqual([
      {
        toolCallId: 'a',
        toolName: 'read_file',
        input: undefined,
        summary: 'denied',
        status: 'error',
        outcome: undefined,
        at: expect.any(Number),
        doneAt: expect.any(Number)
      },
      {
        toolCallId: 'b',
        toolName: 'read_file',
        input: undefined,
        summary: '2 lines',
        status: 'completed',
        outcome: undefined,
        at: expect.any(Number),
        doneAt: expect.any(Number)
      }
    ])
  })

  it('stamps activity rows with their outcome and times, and files the turn meta on the answer', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.ensureConversation()
    vi.useFakeTimers()
    try {
      vi.setSystemTime(1000)
      store.addUserMessage('q')
      const c = store.conversationId!
      listeners.activity!(activity({ conversationId: c, toolCallId: 'a', phase: 'call' }))
      vi.setSystemTime(3000)
      listeners.activity!(
        activity({ conversationId: c, toolCallId: 'a', phase: 'result', outcome: 'denied' })
      )
      listeners.chunk!({ conversationId: c, messageId: 'm1', delta: 'hi', done: false })
      vi.setSystemTime(10000)
      listeners.chunk!({
        conversationId: c,
        messageId: 'm1',
        delta: '',
        done: true,
        usage: { tokens: 4100 }
      })
      expect(store.getToolActivityForMessage('m1')[0]).toMatchObject({
        outcome: 'denied',
        at: 1000,
        doneAt: 3000
      })
      expect(store.messages[1].meta).toEqual({ model: expect.any(String), ms: 9000, tokens: 4100 })
    } finally {
      vi.useRealTimers()
    }
  })

  it('records runs under the turn until it ends, then under the message; a later Run goes to its message', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.ensureConversation()
    const c = store.conversationId!
    store.addUserMessage('q')
    store.recordRun({ runId: 'r1', code: '1', result: {} as never })
    expect(store.turnRuns).toHaveLength(1)
    listeners.chunk!({ conversationId: c, messageId: 'm1', delta: 'x', done: false })
    listeners.chunk!({ conversationId: c, messageId: 'm1', delta: '', done: true })
    expect(store.runsByMessage.m1.map((r) => r.runId)).toEqual(['r1'])
    expect(store.turnRuns).toEqual([])
    store.recordRun({ runId: 'r2', code: '2', result: {} as never }, 'm1')
    expect(store.runsByMessage.m1).toHaveLength(2)
  })

  it('drops a run that lands after the turn ended (Stop, an error, /new), instead of filing it under the next answer', () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('q')
    store.cancelStreaming()
    store.recordRun({ runId: 'late', code: '1', result: {} as never })
    expect(store.turnRuns).toEqual([])
    store.recordRun({ runId: 'r', code: '1', result: {} as never }, 'm9')
    expect(store.runsByMessage.m9).toHaveLength(1)
  })

  it('removeAnswer drops the message, its activity, runs and open state', () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('q')
    store.applyActivity(activity({ conversationId: store.conversationId!, toolCallId: 'a' }))
    store.recordRun({ runId: 'r1', code: '1', result: {} as never })
    store.startStreaming('m1')
    store.appendStreamContent('x')
    store.finishStreaming()
    store.setToolGroupOpen('m1', true)
    store.removeAnswer('m1')
    expect(store.messages.map((m) => m.id)).not.toContain('m1')
    expect(store.getToolActivityForMessage('m1')).toEqual([])
    expect(store.runsByMessage.m1).toBeUndefined()
    expect(store.toolGroupOpen.m1).toBeUndefined()
    expect(store.messages).toHaveLength(1)
  })

  it('showRunCode and requestFocus are plain state the panel watches', () => {
    const store = useAIStore()
    store.showRunCode('1+1', 'sonnet', 3)
    expect(store.codeView).toEqual({ code: '1+1', model: 'sonnet', line: 3 })
    store.closeRunCode()
    expect(store.codeView).toBeNull()
    const before = store.focusRequest
    store.requestFocus()
    expect(store.focusRequest).toBe(before + 1)
  })

  it('files the activity under the message when streaming finishes', () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('hi')
    store.applyActivity(activity({ conversationId: store.conversationId!, toolCallId: 'a' }))
    store.startStreaming('m1')
    store.appendStreamContent('answer')
    store.finishStreaming()

    expect(store.getToolActivityForMessage('m1').map((r) => r.toolCallId)).toEqual(['a'])
    expect(store.streamingActivity).toEqual([])
  })

  it('holds tool requests until answered and clears them on a new conversation', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.newConversation()
    store.addUserMessage('hi') // requests only arrive while a turn is in flight
    const request: ToolRequest = {
      id: 'r1',
      conversationId: store.conversationId!,
      kind: 'permission',
      toolName: 'Bash',
      input: { command: 'ls' },
      canAlwaysAllow: true,
      description: 'Run a command'
    }
    listeners.request!(request)
    expect(store.toolRequests).toEqual([request])
    store.removeToolRequest('r1')
    expect(store.toolRequests).toEqual([])
    listeners.request!(request)
    expect(store.toolRequests.length).toBe(1)
    store.newConversation()
    expect(store.toolRequests).toEqual([])
  })

  it('drops a card when main withdraws the request, and ignores requests while idle', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.newConversation()
    store.addUserMessage('hi')
    const request: ToolRequest = {
      id: 'r1',
      conversationId: store.conversationId!,
      kind: 'run',
      toolName: 'execute_tinker',
      input: {},
      canAlwaysAllow: false,
      description: ''
    }
    listeners.request!(request)
    expect(store.toolRequests.length).toBe(1)
    listeners.withdrawn!({ id: 'r1', conversationId: store.conversationId!, reason: 'timed out' })
    expect(store.toolRequests).toEqual([])

    store.cancelStreaming()
    listeners.request!({ ...request, id: 'late' })
    expect(store.toolRequests).toEqual([])
  })

  it('stores a described error and stops waiting', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.newConversation()
    store.addUserMessage('hi')
    listeners.error!({
      conversationId: store.conversationId!,
      error: { kind: 'auth', message: 'Anthropic rejected the API key.', provider: 'anthropic' }
    })
    expect(store.error?.kind).toBe('auth')
    expect(store.isWaiting).toBe(false)
  })

  it('dropFailedTurn clears the failed state but keeps the user message for retry', () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('run it')
    store.setError({ kind: 'network', message: 'x', provider: 'openai' })
    store.toolRequests.push({
      id: 'r',
      conversationId: store.conversationId!,
      kind: 'run',
      toolName: 'execute_tinker',
      input: {},
      canAlwaysAllow: false,
      description: ''
    })

    store.dropFailedTurn()

    expect(store.error).toBeNull()
    expect(store.toolRequests).toEqual([])
    expect(store.lastUserMessage?.content).toBe('run it')
    expect(store.isWaiting).toBe(true)
  })

  it('ends the waiting state when a turn finishes with tool calls only', () => {
    const store = useAIStore()
    store.ensureListeners()
    store.newConversation()
    store.addUserMessage('hi')
    listeners.chunk!({
      conversationId: store.conversationId!,
      messageId: 'm1',
      delta: '',
      done: true
    })
    expect(store.isWaiting).toBe(false)
    expect(store.isStreaming).toBe(false)
  })

  it('keeps focused, sticky and dismissed chips apart and clears the right ones after a turn', () => {
    const store = useAIStore()
    store.newConversation()
    store.attachFocus({
      kind: 'query',
      runId: 'r1',
      index: 0,
      query: { query: 'select 1', bindings: [], time: 1 }
    })
    store.addSticky({ kind: 'file', path: 'a.php', content: '', lines: 0, totalLines: 0 })
    store.dismissAutomatic('code')
    store.setRunsChoice('all')
    expect(store.focused.map((c) => c.id)).toEqual(['query:r1:0'])
    expect(store.sticky.map((c) => c.id)).toEqual(['file:a.php'])
    store.afterTurn()
    expect(store.focused).toEqual([])
    expect(store.dismissed).toEqual([])
    expect(store.runsChoice).toBe('latest')
    expect(store.sticky).toHaveLength(1)
    store.removeChip('file:a.php')
    expect(store.sticky).toEqual([])
  })

  it('adds a sticky chip once and marks what the model has seen', () => {
    const store = useAIStore()
    store.newConversation()
    const file = { kind: 'file' as const, path: 'a.php', content: '', lines: 0, totalLines: 0 }
    store.addSticky(file)
    store.addSticky(file)
    expect(store.sticky).toHaveLength(1)
    store.markSeen('h1', ['r1'])
    store.markSeen('h2', ['r2'])
    expect(store.seen).toEqual({ codeHash: 'h2', runIds: ['r1', 'r2'] })
    store.newConversation()
    expect(store.seen).toEqual({ codeHash: null, runIds: [] })
  })

  it('keeps the table descriptions it has read, and drops them with the project', async () => {
    const store = useAIStore()
    store.ensureListeners()
    const d = { table: 'sites', columns: [], foreignKeys: [], rowCount: 1, timestamps: [] }
    store.setSchema(d)
    expect(store.schema.sites).toEqual(d)
    const projects = useProjectStore()
    projects.projects = [
      { id: 'a', name: 'A', path: '/a', lastOpened: '' },
      { id: 'b', name: 'B', path: '/b', lastOpened: '' }
    ]
    projects.setActiveProject(projects.projects[0])
    await new Promise((r) => setTimeout(r, 0))
    projects.setActiveProject(projects.projects[1])
    await new Promise((r) => setTimeout(r, 0))
    expect(store.schema).toEqual({})
  })

  it('starts a new conversation when the project changes, dropping chips, seen and the queue', async () => {
    const store = useAIStore()
    const projects = useProjectStore()
    projects.projects = [
      { id: 'p1', name: 'A', path: '/a' },
      { id: 'p2', name: 'B', path: '/b' }
    ] as never
    projects.activeProjectId = 'p1'
    store.ensureListeners()
    const first = store.ensureConversation()
    store.addSticky({
      kind: 'file',
      path: 'app/Models/User.php',
      content: '',
      lines: 0,
      totalLines: 0
    })
    store.markSeen('h', ['r1'])
    store.setQueued({ text: 'later' })
    projects.activeProjectId = 'p2'
    await new Promise((r) => setTimeout(r, 0))
    expect(store.conversationId).not.toBe(first)
    expect(store.sticky).toEqual([])
    expect(store.seen).toEqual({ codeHash: null, runIds: [] })
    expect(store.queued).toBeNull()
    expect(cleared).toContain(first)
  })
})

describe('aiStore migration cards', () => {
  const request = (id: string): ToolRequest => ({
    id,
    conversationId: 'c1',
    kind: 'migration',
    toolName: 'propose_migration',
    input: {},
    canAlwaysAllow: false,
    description: 'Add x',
    projectPath: '/p',
    migration: {
      description: 'Add x',
      name: 'add_x',
      source: '<?php',
      previous: null,
      replacesFile: null,
      sql: [],
      previewMs: 1,
      previewNote: null,
      production: null,
      target: 'local',
      driver: 'sqlite',
      held: null,
      context: { projectPath: '/p' },
      breakGlass: false
    }
  })
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
  })

  it('keeps a card per proposal, files it under the answer, and replaces an open earlier one', () => {
    const s = useAIStore()
    s.conversationId = 'c1'
    s.isWaiting = true
    s.addToolRequest(request('m1'))
    expect(s.migrationsInTurn.map((m) => m.id)).toEqual(['m1'])
    expect(s.migrations.m1).toMatchObject({ state: 'pending', projectPath: '/p', busy: false })
    s.updateMigration('m1', { state: 'written', path: 'database/migrations/a.php' })
    s.addToolRequest(request('m2'))
    expect(s.migrations.m1.state).toBe('replaced')
    s.startStreaming('a1')
    s.finishStreaming()
    expect(s.migrationsFor('a1').map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(s.migrationsInTurn).toEqual([])
  })

  it('replaces only an earlier proposal with the same name', () => {
    const s = useAIStore()
    s.conversationId = 'c1'
    s.isWaiting = true
    s.addToolRequest(request('m1'))
    s.updateMigration('m1', { state: 'written' })
    const other = request('m2')
    s.addToolRequest({ ...other, migration: { ...other.migration!, name: 'add_index_to_posts' } })
    expect(s.migrations.m1.state).toBe('written')
  })

  it('keeps a migrated card when a new proposal arrives, files a tool-only turn under the last message, and clears on a new conversation', () => {
    const s = useAIStore()
    s.conversationId = 'c1'
    s.addUserMessage('add x', [])
    const userId = s.messages[0].id
    s.isWaiting = true
    s.addToolRequest(request('m1'))
    s.updateMigration('m1', { state: 'migrated' })
    s.addToolRequest(request('m2'))
    expect(s.migrations.m1.state).toBe('migrated')
    s.finishStreaming() // no answer text
    expect(s.migrationsFor(userId).map((m) => m.id)).toEqual(['m1', 'm2'])
    s.addMigrationNote('a.php migrated')
    expect(s.migrationNotes).toEqual(['a.php migrated'])
    s.newConversation()
    expect(s.migrations).toEqual({})
    expect(s.migrationNotes).toEqual([])
  })
})

describe('aiStore snapshot and restore', () => {
  const request = (id: string): ToolRequest => ({
    id,
    conversationId: 'c1',
    kind: 'migration',
    toolName: 'propose_migration',
    input: {},
    canAlwaysAllow: false,
    description: 'Add x',
    projectPath: '/p',
    migration: {
      description: 'Add x',
      name: 'add_x',
      source: '<?php',
      previous: null,
      replacesFile: null,
      sql: [],
      previewMs: 1,
      previewNote: null,
      production: null,
      target: 'local',
      driver: 'sqlite',
      held: null,
      context: { projectPath: '/p' },
      breakGlass: false
    }
  })
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
  })

  it('round-trips a thread, as plain data with a title from the first user message', () => {
    const s = useAIStore()
    s.conversationId = 'c1'
    s.addUserMessage('Add a nullable nickname column to users\nand index it', [])
    s.isWaiting = true
    s.addToolRequest(request('m1'))
    s.updateMigration('m1', { state: 'written', path: 'database/migrations/a.php' })
    s.addToolRequest(request('m2'))
    s.startStreaming('a1')
    s.appendStreamContent('Done.')
    s.finishStreaming()
    const snap = s.snapshot('p1')!
    expect(snap).toMatchObject({
      id: 'c1',
      projectId: 'p1',
      title: 'Add a nullable nickname column to users',
      claudeCodeSession: null
    })
    expect(snap.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(snap.migrationsByMessage.a1).toEqual(['m1', 'm2'])
    expect(() => structuredClone(snap)).not.toThrow()

    setActivePinia(createPinia())
    const t = useAIStore()
    t.restore(snap)
    expect(t.conversationId).toBe('c1')
    expect(t.messages.map((m) => m.id)).toEqual(snap.messages.map((m) => m.id))
    expect(t.migrationsFor('a1').map((m) => m.state)).toEqual(['replaced', 'expired'])
    expect(t.toolRequests).toEqual([])
    expect(t.isWaiting || t.isStreaming).toBe(false)
  })

  it('has nothing to snapshot without messages', () => {
    expect(useAIStore().snapshot('p1')).toBeNull()
  })
})

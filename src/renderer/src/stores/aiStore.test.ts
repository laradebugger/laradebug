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
        status: 'error'
      },
      {
        toolCallId: 'b',
        toolName: 'read_file',
        input: undefined,
        summary: '2 lines',
        status: 'completed'
      }
    ])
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

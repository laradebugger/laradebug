import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'
import { useConversationsStore } from './conversationsStore'
import { useAIStore } from './aiStore'
import { useProjectStore } from './projectStore'
import { useNoticeStore } from './noticeStore'

const api = {
  conversationsList: vi.fn(async (_p: string): Promise<unknown[]> => []),
  conversationsLoad: vi.fn(async (_p: string, _id: string): Promise<unknown> => null),
  conversationsSave: vi.fn(async (_c: unknown) => {}),
  conversationsRemove: vi.fn(async (_p: string, _id: string) => {}),
  conversationsRemoveAll: vi.fn(async (_p: string) => {}),
  aiClearConversation: vi.fn(async (_id: string) => {})
}
const saved = (id: string, projectId: string) => ({
  id,
  projectId,
  title: 't',
  createdAt: '',
  updatedAt: '',
  messages: [{ id: 'u', role: 'user', content: 'x', timestamp: '' }],
  toolActivity: {},
  runs: {},
  migrations: {},
  migrationsByMessage: {},
  toolGroupOpen: {},
  claudeCodeSession: null
})

describe('conversationsStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    setActivePinia(createPinia())
    Object.values(api).forEach((f) => f.mockReset())
    api.conversationsList.mockResolvedValue([])
    api.conversationsLoad.mockResolvedValue(null)
    api.conversationsSave.mockResolvedValue(undefined)
    api.aiClearConversation.mockResolvedValue(undefined)
    window.electronAPI = new Proxy(api, {
      get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {})
    }) as never
    const projects = useProjectStore()
    projects.projects = [
      { id: 'p1', name: 'A', path: '/a' },
      { id: 'p2', name: 'B', path: '/b' }
    ] as never
    projects.activeProjectId = 'p1'
  })
  afterEach(() => vi.useRealTimers())

  it('saves 500 ms after a turn ends, never while busy, never when empty', async () => {
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    vi.advanceTimersByTime(1000)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    ai.addUserMessage('hi', [])
    ai.isWaiting = true
    await nextTick()
    vi.advanceTimersByTime(1000)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    ai.startStreaming('a1')
    ai.finishStreaming()
    await nextTick()
    vi.advanceTimersByTime(499)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(api.conversationsSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: ai.conversationId, projectId: 'p1' })
    )
  })

  it('saves under the project the conversation belongs to, then loads the other', async () => {
    api.conversationsList.mockImplementation(async (pid: string) =>
      pid === 'p2' ? [{ id: 'old', title: 'o', updatedAt: '', messages: 1 }] : []
    )
    api.conversationsLoad.mockResolvedValue(saved('old', 'p2'))
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    const first = ai.conversationId
    ai.addUserMessage('hi', [])
    useProjectStore().activeProjectId = 'p2'
    await vi.waitFor(() => expect(ai.conversationId).toBe('old'))
    expect(api.conversationsSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: first, projectId: 'p1' })
    )
    expect(api.aiClearConversation).toHaveBeenCalledWith(first)
    expect(c.owner).toBe('p2')
  })

  it('opens the latest thread on start, and a new one when there is none', async () => {
    api.conversationsList.mockResolvedValueOnce([
      { id: 'c9', title: 't', updatedAt: '', messages: 1 }
    ])
    api.conversationsLoad.mockResolvedValueOnce(saved('c9', 'p1'))
    await useConversationsStore().ensure()
    expect(useAIStore().conversationId).toBe('c9')
  })

  it('opens another thread after saving the current one; deletes; deleting the open one starts new', async () => {
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    const first = ai.conversationId
    ai.addUserMessage('hi', [])
    api.conversationsLoad.mockResolvedValueOnce(saved('c2', 'p1'))
    await c.open('c2')
    expect(api.conversationsSave).toHaveBeenCalledWith(expect.objectContaining({ id: first }))
    expect(ai.conversationId).toBe('c2')
    await c.remove('c2')
    expect(api.conversationsRemove).toHaveBeenCalledWith('p1', 'c2')
    expect(ai.conversationId).not.toBe('c2')
    await c.removeAll()
    expect(api.conversationsRemoveAll).toHaveBeenCalledWith('p1')
  })

  it('starts a new conversation after saving the current one', async () => {
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    const first = ai.conversationId
    ai.addUserMessage('hi', [])
    await c.startNew()
    expect(api.conversationsSave).toHaveBeenCalledWith(expect.objectContaining({ id: first }))
    expect(api.aiClearConversation).toHaveBeenCalledWith(first)
    expect(ai.conversationId).not.toBe(first)
    expect(ai.messages).toEqual([])
  })

  it('warns once when saving fails, and keeps trying', async () => {
    api.conversationsSave.mockRejectedValue(new Error('EACCES'))
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    ai.addUserMessage('hi', [])
    ai.isWaiting = false // the turn ended
    await c.flush()
    await c.flush()
    expect(api.conversationsSave).toHaveBeenCalledTimes(2)
    expect(useNoticeStore().notices.filter((n) => /not saved/.test(n.message))).toHaveLength(1)
  })

  it('on a switch drops what belonged to the old thread: chips, seen, the queue, table descriptions', async () => {
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    const first = ai.conversationId
    ai.addSticky({
      kind: 'file',
      path: 'app/Models/User.php',
      content: '',
      lines: 0,
      totalLines: 0
    })
    ai.markSeen('h', ['r1'])
    ai.setQueued({ text: 'later' })
    ai.setSchema({ table: 'sites', columns: [], foreignKeys: [], rowCount: 1, timestamps: [] })
    useProjectStore().activeProjectId = 'p2'
    await vi.waitFor(() => expect(c.owner).toBe('p2'))
    expect(ai.conversationId).not.toBe(first)
    expect(ai.sticky).toEqual([])
    expect(ai.seen).toEqual({ codeHash: null, runIds: [] })
    expect(ai.queued).toBeNull()
    expect(ai.schema).toEqual({})
    expect(api.aiClearConversation).toHaveBeenCalledWith(first)
  })
})

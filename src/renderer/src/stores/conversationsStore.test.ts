import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick, defineComponent } from 'vue'
import { mount } from '@vue/test-utils'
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

  it('saves under the project the conversation belongs to, then starts the other empty', async () => {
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
    // the other project starts empty; its latest is in the list, one click away
    await vi.waitFor(() => expect(c.owner).toBe('p2'))
    expect(ai.conversationId).not.toBe('old')
    expect(ai.conversationId).not.toBe(first)
    expect(ai.messages).toEqual([])
    expect(c.list.map((r) => r.id)).toEqual(['old'])
    expect(api.conversationsLoad).not.toHaveBeenCalled()
    expect(api.conversationsSave).toHaveBeenCalledWith(
      expect.objectContaining({ id: first, projectId: 'p1' })
    )
    expect(api.aiClearConversation).toHaveBeenCalledWith(first)
    expect(c.owner).toBe('p2')
  })

  it('a switch while an answer streams: the thread is saved under its own project, the other starts empty', async () => {
    api.conversationsList.mockImplementation(async (pid: string) =>
      pid === 'p2' ? [{ id: 'p2-old', title: 'o', updatedAt: '', messages: 1 }] : []
    )
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    const thread = ai.conversationId
    ai.addUserMessage('why did the deploy fail', [])
    ai.startStreaming('a1')
    ai.appendStreamContent('Because the migr')
    expect(ai.isStreaming).toBe(true)
    useProjectStore().activeProjectId = 'p2'
    await vi.waitFor(() => expect(c.owner).toBe('p2'))
    // the streaming thread went to p1, never to p2
    const saves = api.conversationsSave.mock.calls.map(
      ([saved]) => saved as { id: string; projectId: string }
    )
    expect(saves.filter((x) => x.id === thread).map((x) => x.projectId)).toEqual(['p1'])
    expect(saves.some((x) => x.projectId === 'p2')).toBe(false)
    // its turn is stopped in main, and p2 starts empty with its own list
    expect(api.aiClearConversation).toHaveBeenCalledWith(thread)
    expect(ai.conversationId).not.toBe(thread)
    expect(ai.messages).toEqual([])
    expect(ai.isStreaming).toBe(false)
    expect(c.list.map((r) => r.id)).toEqual(['p2-old'])
  })

  it('starts empty, with the latest thread in the list', async () => {
    api.conversationsList.mockResolvedValueOnce([
      { id: 'c9', title: 't', updatedAt: '', messages: 1 }
    ])
    api.conversationsLoad.mockResolvedValueOnce(saved('c9', 'p1'))
    const c = useConversationsStore()
    await c.ensure()
    expect(useAIStore().conversationId).not.toBe('c9')
    expect(useAIStore().messages).toEqual([])
    expect(c.list.map((r) => r.id)).toEqual(['c9'])
    expect(api.conversationsLoad).not.toHaveBeenCalled()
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

  it('keeps saving and switching after the component that started it unmounts', async () => {
    const Host = defineComponent({
      setup() {
        void useConversationsStore().ensure()
        return () => null
      }
    })
    const w = mount(Host)
    await vi.waitFor(() => expect(useConversationsStore().owner).toBe('p1'))
    w.unmount()
    const ai = useAIStore()
    ai.addUserMessage('hi', [])
    ai.isWaiting = false
    await nextTick()
    vi.advanceTimersByTime(500)
    expect(api.conversationsSave).toHaveBeenCalled()
    useProjectStore().activeProjectId = 'p2'
    await vi.waitFor(() => expect(useConversationsStore().owner).toBe('p2'))
  })

  it('a fast A→B→A switch ends on A, whatever order the lists arrive in', async () => {
    let resolveB: () => void = () => {}
    api.conversationsList.mockImplementation((pid: string) =>
      pid === 'p2'
        ? new Promise(
            (r) => (resolveB = () => r([{ id: 'p2-t', title: 't', updatedAt: '', messages: 1 }]))
          )
        : Promise.resolve([{ id: 'p1-t', title: 't', updatedAt: '', messages: 1 }])
    )
    const c = useConversationsStore()
    await c.ensure()
    useProjectStore().activeProjectId = 'p2'
    await nextTick()
    useProjectStore().activeProjectId = 'p1'
    await vi.waitFor(() => expect(api.conversationsList).toHaveBeenCalledTimes(3))
    await vi.waitFor(() => expect(c.owner).toBe('p1'))
    resolveB()
    await Promise.resolve()
    await Promise.resolve()
    expect(c.owner).toBe('p1')
    expect(c.list.map((r) => r.id)).toEqual(['p1-t'])
  })

  it('does not save a thread that was only opened', async () => {
    api.conversationsList.mockResolvedValue([{ id: 'c9', title: 't', updatedAt: '', messages: 1 }])
    api.conversationsLoad.mockResolvedValue(saved('c9', 'p1'))
    await useConversationsStore().ensure()
    await nextTick()
    vi.advanceTimersByTime(2000)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    await useConversationsStore().flush(true)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    useAIStore().addUserMessage('more', [])
    await useConversationsStore().flush(true)
    expect(api.conversationsSave).toHaveBeenCalledTimes(1)
  })

  it('lets a send wait until a switch or the start has settled', async () => {
    let resolveLoad: () => void = () => {}
    api.conversationsList.mockImplementation(
      () =>
        new Promise(
          (r) => (resolveLoad = () => r([{ id: 'c9', title: 't', updatedAt: '', messages: 1 }]))
        )
    )
    const c = useConversationsStore()
    const ready = c.ensure()
    let done = false
    void c.settled().then(() => (done = true))
    await Promise.resolve()
    await Promise.resolve()
    expect(done).toBe(false)
    resolveLoad()
    await ready
    await c.settled()
    expect(done).toBe(true)
    expect(c.list.map((r) => r.id)).toEqual(['c9'])
  })

  it('deleting the open thread stops its turn first and is not saved back; a failed delete says so', async () => {
    const c = useConversationsStore()
    await c.ensure()
    const ai = useAIStore()
    ai.addUserMessage('hi', [])
    ai.isWaiting = false
    await nextTick() // a timed save is pending
    const id = ai.conversationId!
    let resolveRemove: () => void = () => {}
    api.conversationsRemove.mockImplementation(() => new Promise<void>((r) => (resolveRemove = r)))
    const removing = c.remove(id)
    expect(ai.conversationId).not.toBe(id)
    expect(api.aiClearConversation).toHaveBeenCalledWith(id)
    vi.advanceTimersByTime(1000)
    expect(api.conversationsSave).not.toHaveBeenCalled()
    resolveRemove()
    await removing
    api.conversationsRemoveAll.mockRejectedValueOnce(new Error('EPERM'))
    await c.removeAll()
    expect(useNoticeStore().notices.some((n) => /not deleted/.test(n.message))).toBe(true)
  })
})

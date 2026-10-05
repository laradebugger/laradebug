import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ConversationList from './ConversationList.vue'
import { useConversationsStore } from '../../stores/conversationsStore'
import { useAIStore } from '../../stores/aiStore'

const confirm = vi.hoisted(() => ({ answer: true }))
vi.mock('../../composables/useConfirm', () => ({
  useConfirm: () => ({ ask: vi.fn(async () => confirm.answer) })
}))

describe('ConversationList', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    confirm.answer = true
    window.electronAPI = new Proxy({}, { get: () => () => () => {} }) as never
  })
  const setup = () => {
    const store = useConversationsStore()
    store.list = [
      {
        id: 'c1',
        title: 'Add nickname to users',
        updatedAt: new Date().toISOString(),
        messages: 4
      },
      {
        id: 'c2',
        title: 'Drop waitlist',
        updatedAt: new Date(Date.now() - 3 * 86400_000).toISOString(),
        messages: 2
      }
    ]
    useAIStore().conversationId = 'c1'
    const open = vi.spyOn(store, 'open').mockResolvedValue()
    const remove = vi.spyOn(store, 'remove').mockResolvedValue()
    const removeAll = vi.spyOn(store, 'removeAll').mockResolvedValue()
    const w = mount(ConversationList, { props: { open: true, anchorEl: null }, attachTo: '#app' })
    return { w, open, remove, removeAll }
  }
  const q = (sel: string) => document.querySelector(sel) as HTMLElement
  const all = (sel: string) => [...document.querySelectorAll(sel)] as HTMLElement[]

  it('lists the threads with their title and size, the current one marked', async () => {
    const { w } = setup()
    await flushPromises()
    const rows = all('[data-test="conv-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('Add nickname to users')
    expect(rows[0].textContent).toContain('4 messages')
    expect(rows[0].getAttribute('aria-current')).toBe('true')
    expect(rows[1].getAttribute('aria-current')).toBeNull()
    expect(q('[data-test="conv-privacy"]').textContent).toContain(
      'may contain data the assistant read from your databases'
    )
    w.unmount()
  })

  it('opens a thread and closes', async () => {
    const { w, open } = setup()
    await flushPromises()
    all('[data-test="conv-row"]')[1].click()
    await flushPromises()
    expect(open).toHaveBeenCalledWith('c2')
    expect(w.emitted('close')).toBeTruthy()
    w.unmount()
  })

  it('deletes one or all only after a confirm', async () => {
    const { w, remove, removeAll } = setup()
    await flushPromises()
    confirm.answer = false
    q('[data-test="conv-delete-c2"]').click()
    await flushPromises()
    expect(remove).not.toHaveBeenCalled()
    confirm.answer = true
    q('[data-test="conv-delete-c2"]').click()
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('c2')
    q('[data-test="conv-delete-all"]').click()
    await flushPromises()
    expect(removeAll).toHaveBeenCalled()
    w.unmount()
  })

  it('says so when there is nothing yet', async () => {
    setActivePinia(createPinia())
    const w = mount(ConversationList, { props: { open: true, anchorEl: null }, attachTo: '#app' })
    await flushPromises()
    expect(q('[data-test="conv-empty"]').textContent).toContain('No earlier conversations')
    w.unmount()
  })
})

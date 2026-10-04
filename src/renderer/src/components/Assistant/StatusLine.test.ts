import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import StatusLine from './StatusLine.vue'
import { useAIStore } from '../../stores/aiStore'

describe('StatusLine', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = new Proxy({}, { get: () => () => () => {} }) as never
  })

  it('shows nothing while idle', () => {
    const w = mount(StatusLine)
    expect(w.find('[data-test="status-text"]').exists()).toBe(false)
  })

  it('says what the model is doing with a three-dot pulse and a Stop button with its key', async () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('hi')
    const w = mount(StatusLine)
    await w.vm.$nextTick()
    expect(w.get('[data-test="status-text"]').text()).toMatch(/^Thinking/)
    expect(w.findAll('[data-test="status-pulse"] span')).toHaveLength(3)
    expect(w.get('[data-test="status-stop"]').text()).toContain('Stop')
    expect(w.get('[data-test="status-stop"]').text()).toContain('esc')
  })

  it('names the file a tool is reading', async () => {
    const store = useAIStore()
    store.newConversation()
    store.addUserMessage('hi')
    store.applyActivity({
      conversationId: store.conversationId!,
      messageId: 'm',
      toolCallId: 'a',
      toolName: 'Read',
      phase: 'call',
      input: { file_path: '/p/app/Models/User.php' }
    })
    const w = mount(StatusLine)
    await w.vm.$nextTick()
    expect(w.get('[data-test="status-text"]').text()).toContain('Reading app/Models/User.php')
  })
})

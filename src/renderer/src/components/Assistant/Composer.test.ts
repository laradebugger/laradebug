import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import Composer from './Composer.vue'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'

describe('Composer', () => {
  const api = {
    aiSendMessage: vi.fn(async () => {}),
    aiGetModels: vi.fn(async () => ({ available: true, models: [] })),
    updateSettings: vi.fn(async () => ({})),
    readFile: vi.fn(),
    platform: 'linux'
  }
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.aiSendMessage.mockClear()
    window.electronAPI = new Proxy(api, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'm',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    useAIStore().newConversation()
  })

  it('the message box has the input edge, accent on focus', () => {
    const w = mount(Composer, { attachTo: '#app' })
    const box = w.get('[data-test="composer-input"]').element.closest('.rounded-lg') as HTMLElement
    expect(box.className).toContain('theme-edge')
    expect(box.className).not.toMatch(/(^|\s)theme-border(\s|$)/)
    w.unmount()
  })

  it('sends on Enter, breaks the line on Shift+Enter, and does not send an empty message', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    const input = w.get('[data-test="composer-input"]')
    await input.trigger('keydown', { key: 'Enter' })
    expect(api.aiSendMessage).not.toHaveBeenCalled()
    await input.setValue('why?')
    await input.trigger('keydown', { key: 'Enter', shiftKey: true })
    expect(api.aiSendMessage).not.toHaveBeenCalled()
    await input.trigger('keydown', { key: 'Enter' })
    await w.vm.$nextTick()
    await new Promise((r) => setTimeout(r, 0))
    expect(api.aiSendMessage).toHaveBeenCalledTimes(1)
    expect((input.element as HTMLTextAreaElement).value).toBe('')
  })

  it('does not send Enter while an input method is composing', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    const input = w.get('[data-test="composer-input"]')
    await input.setValue('日本')
    await input.trigger('keydown', { key: 'Enter', isComposing: true })
    await new Promise((r) => setTimeout(r, 0))
    expect(api.aiSendMessage).not.toHaveBeenCalled()
    expect((input.element as HTMLTextAreaElement).value).toBe('日本')
  })

  it('queues while a turn runs and says so', async () => {
    const store = useAIStore()
    const w = mount(Composer, { attachTo: '#app' })
    store.startStreaming('m1')
    await w.vm.$nextTick()
    expect(w.get('[data-test="composer-input"]').attributes('placeholder')).toContain(
      'Queue a follow-up'
    )
    await w.get('[data-test="composer-input"]').setValue('later')
    await w.get('[data-test="composer-input"]').trigger('keydown', { key: 'Enter' })
    expect(store.queued).toEqual({ text: 'later' })
    expect(w.get('[data-test="composer-queued"]').text()).toContain('later')
  })

  it('opens the slash menu on / and sends the picked action', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    const input = w.get('[data-test="composer-input"]')
    await input.setValue('/ex')
    expect(w.find('[data-test="slash-explain"]').exists()).toBe(true)
    await input.trigger('keydown', { key: 'Enter' })
    await w.vm.$nextTick()
    await new Promise((r) => setTimeout(r, 0))
    const [, messages] = api.aiSendMessage.mock.calls[0] as unknown as [
      string,
      { content: string; prompt?: string }[]
    ]
    expect(messages[0].content).toBe('What this code does')
    expect(messages[0].prompt).toContain('Explain')
  })

  it('Escape closes the slash menu first, then stops the stream', async () => {
    const store = useAIStore()
    const w = mount(Composer, { attachTo: '#app' })
    const input = w.get('[data-test="composer-input"]')
    await input.setValue('/')
    await input.trigger('keydown', { key: 'Escape' })
    expect(w.find('[data-test="slash-explain"]').exists()).toBe(false)
    store.startStreaming('m1')
    await input.trigger('keydown', { key: 'Escape' })
    expect(store.isStreaming).toBe(false)
  })

  it('hands a queued message back to the textarea when the turn fails', async () => {
    const store = useAIStore()
    const w = mount(Composer, { attachTo: '#app' })
    store.startStreaming('m1')
    await w.get('[data-test="composer-input"]').setValue('later')
    await w.get('[data-test="composer-input"]').trigger('keydown', { key: 'Enter' })
    expect(store.queued).toEqual({ text: 'later' })
    store.setError({ kind: 'network', message: 'x', provider: 'anthropic' })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(store.queued).toBeNull()
    expect((w.get('[data-test="composer-input"]').element as HTMLTextAreaElement).value).toBe(
      'later'
    )
    expect(w.find('[data-test="composer-queued"]').exists()).toBe(false)
  })
  it('keeps the draft in the store, so it survives the panel moving', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    await w.get('[data-test="composer-input"]').setValue('half a question')
    expect(useAIStore().draft).toBe('half a question')
    w.unmount()
    const again = mount(Composer, { attachTo: '#app' })
    expect((again.get('[data-test="composer-input"]').element as HTMLTextAreaElement).value).toBe(
      'half a question'
    )
    again.unmount()
  })

  it('files dropped on the composer are attached', async () => {
    const read = vi.fn(async (paths: string[]) =>
      paths.map((path) => ({
        path,
        ok: true,
        attachment: {
          kind: 'image' as const,
          name: 'shot.png',
          mediaType: 'image/png' as const,
          bytes: 2048,
          data: 'iVBORw0KGgo='
        }
      }))
    )
    Object.assign(api, { readDroppedFiles: read })
    const w = mount(Composer, { attachTo: '#app' })
    const box = w.get('[data-test="composer-box"]').element
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File(['x'], 'shot.png')], types: ['Files'] }
    })
    box.dispatchEvent(drop)
    await vi.waitFor(() =>
      expect(read).toHaveBeenCalledWith([expect.objectContaining({ name: 'shot.png' })])
    )
    await vi.waitFor(() => expect(useAIStore().focused).toHaveLength(1))
    w.unmount()
  })

  it('a message with only a file attached can be sent', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    useAIStore().attachFocus({
      kind: 'image' as const,
      name: 'shot.png',
      mediaType: 'image/png' as const,
      bytes: 2048,
      data: 'iVBORw0KGgo='
    })
    await w.vm.$nextTick()
    const sendButton = w.get('[data-test="composer-send"]')
    expect(sendButton.attributes('disabled')).toBeUndefined()
    await sendButton.trigger('click')
    await vi.waitFor(() => expect(api.aiSendMessage).toHaveBeenCalled())
    w.unmount()
  })

  it('one message carries at most 20 MB of images and PDFs; what does not fit is named', async () => {
    const { useNoticeStore } = await import('../../stores/noticeStore')
    const pdf = (name: string) => ({
      path: name,
      ok: true,
      attachment: { kind: 'pdf', name, bytes: 12 * 1024 * 1024, pages: 1, data: 'AAAA' }
    })
    Object.assign(api, { readDroppedFiles: vi.fn(async () => [pdf('a.pdf'), pdf('b.pdf')]) })
    const w = mount(Composer, { attachTo: '#app' })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File(['x'], 'a.pdf'), new File(['x'], 'b.pdf')], types: ['Files'] }
    })
    w.get('[data-test="composer-box"]').element.dispatchEvent(drop)
    await vi.waitFor(() =>
      expect(useAIStore().focused.map((c) => c.attachment.kind)).toEqual(['pdf'])
    )
    expect(useNoticeStore().notices[0].message).toContain('b.pdf (over 20 MB in one message)')
    w.unmount()
  })

  it('only files are taken: a text drag passes through; the outline does not flicker over the textarea', async () => {
    const w = mount(Composer, { attachTo: '#app' })
    const box = w.get('[data-test="composer-box"]')
    const drag = (type: string, types: string[]) => {
      const e = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperty(e, 'dataTransfer', { value: { files: [], types } })
      box.element.dispatchEvent(e)
      return e
    }
    // dragging selected text from the editor: left alone
    expect(drag('dragover', ['text/plain']).defaultPrevented).toBe(false)
    await w.vm.$nextTick()
    expect(box.classes()).not.toContain('theme-edge-focus')
    // files: entering the box, then its textarea (enter child before leaving parent), keeps it on
    drag('dragenter', ['Files'])
    drag('dragenter', ['Files'])
    drag('dragleave', ['Files'])
    expect(drag('dragover', ['Files']).defaultPrevented).toBe(true)
    await w.vm.$nextTick()
    expect(box.classes()).toContain('theme-edge-focus')
    drag('dragleave', ['Files'])
    await w.vm.$nextTick()
    expect(box.classes()).not.toContain('theme-edge-focus')
    w.unmount()
  })

  it('a dropped file that is not on disk (dragged from a browser) is named, not lost', async () => {
    const { useNoticeStore } = await import('../../stores/noticeStore')
    const read = vi.fn(async () => [])
    Object.assign(api, {
      readDroppedFiles: read,
      getPathForFile: (f: File) => (f.name === 'from-browser.png' ? '' : `/Users/me/${f.name}`)
    })
    const w = mount(Composer, { attachTo: '#app' })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [new File(['x'], 'from-browser.png')], types: ['Files'] }
    })
    w.get('[data-test="composer-box"]').element.dispatchEvent(drop)
    await vi.waitFor(() =>
      expect(useNoticeStore().notices[0]?.message).toContain(
        'from-browser.png (not a file on disk: save it first)'
      )
    )
    w.unmount()
  })
})

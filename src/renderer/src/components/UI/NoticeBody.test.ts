import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import NoticeBody from './NoticeBody.vue'
import { useNoticeStore, notify } from '../../stores/noticeStore'

// happy-dom does no layout: a message "overflows" when its scrollWidth beats its clientWidth
function layout(scroll: number, client: number): void {
  Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
    configurable: true,
    get: () => scroll
  })
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => client
  })
}

function show(input: Parameters<typeof notify>[0]) {
  notify(input)
  const notice = useNoticeStore().notices[0]
  return mount(NoticeBody, { props: { notice }, attachTo: '#app' })
}
const dialog = () => document.querySelector('#overlays [role="dialog"]')

describe('NoticeBody details', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).scrollWidth
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).clientWidth
  })

  it('a message that fits its line has no Details', async () => {
    layout(100, 300)
    const w = show({ kind: 'error', message: 'Commit failed' })
    await flushPromises()
    expect(w.find('[data-test="notice-details"]').exists()).toBe(false)
    w.unmount()
  })

  it('a message cut off by its line gets Details, which shows all of it with Copy', async () => {
    layout(900, 300)
    const long = 'Could not start the session: php artisan tinker exited with code 255 because …'
    const w = show({ kind: 'error', message: long })
    await flushPromises()
    await w.get('[data-test="notice-details"]').trigger('click')
    await flushPromises()
    expect(dialog()?.textContent).toContain(long)
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    ;(dialog()!.querySelector('[data-test="notice-copy"]') as HTMLElement).click()
    expect(writeText).toHaveBeenCalledWith(long)
    w.unmount()
  })

  it('a breakdown passed with the notice always gets Details, and the dialog shows it', async () => {
    layout(100, 300)
    const w = show({
      kind: 'error',
      message: 'Run failed',
      detail: 'PHP Fatal error: …\nStack trace:'
    })
    await flushPromises()
    await w.get('[data-test="notice-details"]').trigger('click')
    await flushPromises()
    expect(dialog()?.textContent).toContain('Stack trace:')
    w.unmount()
  })

  it('the notice does not time out while its details are open', async () => {
    layout(900, 300)
    const w = show({ kind: 'info', message: 'x'.repeat(200) })
    const s = useNoticeStore()
    const pause = vi.spyOn(s, 'pause')
    await flushPromises()
    await w.get('[data-test="notice-details"]').trigger('click')
    await w.trigger('mouseleave')
    expect(pause).toHaveBeenCalled()
    expect(s.notices).toHaveLength(1)
    w.unmount()
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import ConfirmModal from './ConfirmModal.vue'
import { useConfirm } from '../../composables/useConfirm'

describe('ConfirmModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('answers false on Escape and true on the confirm button', async () => {
    const w = mount(ConfirmModal)
    const { ask } = useConfirm()
    const first = ask({ title: 'Discard?', message: 'Unsaved changes', confirmLabel: 'Discard' })
    await nextTick()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    await expect(first).resolves.toBe(false)
    const second = ask({
      title: 'Delete?',
      message: 'Gone',
      confirmLabel: 'Delete',
      destructive: true
    })
    await nextTick()
    ;(document.querySelector('#overlays [data-test="confirm"]') as HTMLElement).click()
    await expect(second).resolves.toBe(true)
    w.unmount()
  })

  it('does not treat ⌘↵ as a confirmation', async () => {
    const w = mount(ConfirmModal)
    const { ask, answer } = useConfirm()
    let settled: boolean | null = null
    const pending = ask({ title: 'Discard?', message: 'Unsaved', confirmLabel: 'Discard' })
    void pending.then((v) => (settled = v))
    await nextTick()
    document
      .querySelector('#overlays [role="dialog"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
    await nextTick()
    expect(settled).toBeNull()
    answer(false)
    await expect(pending).resolves.toBe(false)
    w.unmount()
  })
})

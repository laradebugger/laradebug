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
    const second = ask({ title: 'Delete?', message: 'Gone', confirmLabel: 'Delete', destructive: true })
    await nextTick()
    ;(document.querySelector('#overlays [data-test="confirm"]') as HTMLElement).click()
    await expect(second).resolves.toBe(true)
    w.unmount()
  })
})

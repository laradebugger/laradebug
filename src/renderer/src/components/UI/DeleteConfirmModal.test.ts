import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import DeleteConfirmModal from './DeleteConfirmModal.vue'

describe('DeleteConfirmModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('closes on Escape even when nothing inside was clicked first', async () => {
    const w = mount(DeleteConfirmModal, {
      props: { show: true, title: 'Delete snippet', message: 'Really?', itemName: 'Fresh user' }
    })
    await nextTick()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })

  it('does not delete on ⌘↵', async () => {
    const w = mount(DeleteConfirmModal, {
      props: { show: true, title: 'Delete snippet', message: 'Really?', itemName: 'Fresh user' }
    })
    await nextTick()
    document
      .querySelector('#overlays [role="dialog"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true }))
    expect(w.emitted('confirm')).toBeUndefined()
    w.unmount()
  })
})

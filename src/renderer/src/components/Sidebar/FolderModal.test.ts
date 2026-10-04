import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import FolderModal from './FolderModal.vue'

describe('FolderModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('is a dialog that closes on Escape and focuses the name field', async () => {
    const w = mount(FolderModal, { props: { show: true } })
    await nextTick()
    await nextTick()
    const dialog = document.querySelector('#overlays [role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect((document.activeElement as HTMLInputElement).placeholder).toBe('My Folder')
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })
})

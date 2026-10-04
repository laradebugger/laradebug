import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import CaptureSettingsModal from './CaptureSettingsModal.vue'

describe('CaptureSettingsModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = {} as never
  })

  it('closes on Escape', async () => {
    const w = mount(CaptureSettingsModal, { props: { show: true } })
    await nextTick()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(w.emitted('close')).toHaveLength(1)
    w.unmount()
  })
})

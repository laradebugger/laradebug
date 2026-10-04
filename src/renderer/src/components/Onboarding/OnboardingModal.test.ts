import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import OnboardingModal from './OnboardingModal.vue'

describe('OnboardingModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = {} as never
  })

  it('cannot be closed with Escape or the backdrop', async () => {
    const w = mount(OnboardingModal, { props: { show: true } })
    await nextTick()
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    ;(document.querySelector('#overlays [data-test="backdrop"]') as HTMLElement).click()
    expect(document.querySelector('#overlays [role="dialog"]')).not.toBeNull()
    expect(w.emitted('complete')).toBeUndefined()
    expect(document.querySelector('#overlays [aria-label="Close"]')).toBeNull()
    w.unmount()
  })
})

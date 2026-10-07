import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import AboutModal from './AboutModal.vue'

describe('AboutModal', () => {
  it('shows the LD mark, not the old code-bracket tile', async () => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = {
      getAppInfo: vi.fn(async () => ({
        version: '0.0.27',
        electronVersion: '33',
        chromeVersion: '130',
        nodeVersion: '20'
      })),
      updateGetStatus: vi.fn(async () => ({ state: 'idle' })),
      onUpdateStatus: vi.fn(() => () => {})
    } as never
    const w = mount(AboutModal, { props: { show: false }, attachTo: '#app' })
    await w.setProps({ show: true })
    await flushPromises()
    const dialog = document.querySelector('#overlays')!
    expect(dialog.querySelector('svg[aria-label="Laradebug"]')).not.toBeNull()
    expect(dialog.querySelector('.theme-accent-bg')).toBeNull()
    w.unmount()
  })
})

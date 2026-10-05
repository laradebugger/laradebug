import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import BreakGlassModal from './BreakGlassModal.vue'

const start = vi.fn(async () => Date.now() + 15 * 60_000)

describe('BreakGlassModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    start.mockClear()
    window.electronAPI = new Proxy(
      { breakGlassStart: start },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
  })
  const el = (sel: string) => document.querySelector(sel) as HTMLInputElement

  it('breaks glass only once the project name is typed exactly, for the chosen time', async () => {
    const w = mount(BreakGlassModal, {
      props: { open: true, projectPath: '/sites/deployer', projectName: 'deployer' },
      attachTo: '#app'
    })
    await flushPromises()
    expect(el('[data-test="bg-minutes-30"]').checked).toBe(true)
    expect(el('[data-test="bg-confirm"]').disabled).toBe(true)
    const name = el('[data-test="bg-name"]')
    name.value = 'Deployer'
    name.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(el('[data-test="bg-confirm"]').disabled).toBe(true)
    name.value = 'deployer'
    name.dispatchEvent(new Event('input'))
    el('[data-test="bg-minutes-15"]').click()
    await flushPromises()
    expect(el('[data-test="bg-confirm"]').disabled).toBe(false)
    el('[data-test="bg-confirm"]').click()
    await flushPromises()
    expect(start).toHaveBeenCalledWith('/sites/deployer', 15, 'deployer')
    expect(w.emitted('close')).toBeTruthy()
    w.unmount()
  })
})

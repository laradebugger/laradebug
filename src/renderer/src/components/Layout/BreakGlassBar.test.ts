import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import BreakGlassBar from './BreakGlassBar.vue'
import { useProjectStore } from '../../stores/projectStore'

describe('BreakGlassBar', () => {
  const api = {
    breakGlassStatus: vi.fn(async (): Promise<Record<string, number>> => ({})),
    breakGlassExtend: vi.fn(async () => Date.now() + 120_000),
    breakGlassEnd: vi.fn(async () => {}),
    breakGlassLog: vi.fn(async () => [])
  }
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    window.electronAPI = new Proxy(api, {
      get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {})
    }) as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'deployer', path: '/sites/deployer' }] as never
    projects.activeProjectId = 'p1'
  })
  afterEach(() => vi.useRealTimers())

  it('shows nothing while the active project is not in break glass', async () => {
    const w = mount(BreakGlassBar, { attachTo: '#app' })
    await flushPromises()
    expect(w.find('[data-test="bg-bar"]').exists()).toBe(false)
  })

  it('counts down, extends, opens the log and ends', async () => {
    api.breakGlassStatus.mockResolvedValueOnce({ '/sites/deployer': Date.now() + 59_000 })
    const w = mount(BreakGlassBar, { attachTo: '#app' })
    await flushPromises()
    const bar = w.get('[data-test="bg-bar"]')
    expect(bar.text()).toContain('BREAK GLASS')
    expect(bar.text()).toContain('deployer')
    expect(bar.text()).toContain('0:59')
    // the actions take the bar's red, not the grey of a plain link
    for (const t of ['bg-extend', 'bg-log'])
      expect(w.get(`[data-test="${t}"]`).attributes('data-tone')).toBe('inherit')
    await w.get('[data-test="bg-extend"]').trigger('click')
    expect(api.breakGlassExtend).toHaveBeenCalledWith('/sites/deployer')
    await w.get('[data-test="bg-log"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-test="bg-log-modal"]')).not.toBeNull()
    await w.get('[data-test="bg-end"]').trigger('click')
    await flushPromises()
    expect(api.breakGlassEnd).toHaveBeenCalledWith('/sites/deployer')
    expect(w.find('[data-test="bg-bar"]').exists()).toBe(false)
    w.unmount()
  })
})

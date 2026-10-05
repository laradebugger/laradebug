import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import StatusBar from './StatusBar.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { usePalette } from '../../composables/usePalette'

describe('StatusBar', () => {
  const projectInfo = vi.fn()
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    projectInfo.mockReset()
    usePalette().close()
    window.electronAPI = new Proxy(
      { projectInfo },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'A', path: '/a' }] as never
    projects.activeProjectId = 'p1'
    useSessionStore().setActiveProject('p1')
  })
  afterEach(() => vi.useRealTimers())

  it('shows — while loading, then the values; sqlite shows the file name', async () => {
    projectInfo.mockResolvedValue({
      php: '8.3.12',
      laravel: '11.9.0',
      connection: 'sqlite',
      database: '/a/database/database.sqlite'
    })
    const w = mount(StatusBar)
    expect(w.get('[data-test="status-info"]').text()).toContain('—')
    await flushPromises()
    expect(w.get('[data-test="status-info"]').text()).toBe(
      'PHP 8.3.12 · Laravel 11.9.0 · sqlite · database.sqlite'
    )
  })

  it('shows the environment, production in red with its reasons on hover', async () => {
    projectInfo.mockResolvedValueOnce({
      php: '8.3',
      laravel: '11',
      connection: 'mysql',
      database: 'shop',
      environment: 'staging',
      host: '127.0.0.1'
    })
    const w = mount(StatusBar)
    await flushPromises()
    const badge = w.get('[data-test="env-badge"]')
    expect(badge.text()).toBe('staging')
    expect(badge.classes()).not.toContain('env-production')
    useProjectStore().projects[0].production = { treatAs: true, allowWrites: false }
    await flushPromises()
    expect(badge.text()).toBe('production')
    expect(badge.classes()).toContain('env-production')
    expect(badge.attributes('title')).toContain('the project is marked production')
  })

  it('keeps the last values when a refresh fails', async () => {
    projectInfo.mockResolvedValueOnce({
      php: '8.3',
      laravel: '11',
      connection: 'mysql',
      database: 'app'
    })
    const w = mount(StatusBar)
    await flushPromises()
    projectInfo.mockRejectedValueOnce(new Error('no db'))
    useSessionStore().setExecutionTarget('p1', 'remote-1')
    await flushPromises()
    expect(projectInfo).toHaveBeenCalledTimes(2)
    expect(w.get('[data-test="status-info"]').text()).toBe('PHP 8.3 · Laravel 11 · mysql · app')
  })

  it('says Ready, Running with the seconds, and Failed after an error', async () => {
    projectInfo.mockResolvedValue({
      php: '8.3',
      laravel: '11',
      connection: 'mysql',
      database: 'app'
    })
    const w = mount(StatusBar)
    const session = useSessionStore()
    expect(w.get('[data-test="status-state"]').text()).toBe('Ready')
    session.setExecuting('p1', true)
    await vi.advanceTimersByTimeAsync(1400) // the strip ticks every 200 ms
    expect(w.get('[data-test="status-state"]').text()).toBe('Running · 1.4 s')
    session.setExecuting('p1', false)
    session.setResult('p1', { status: 'error' } as never)
    await w.vm.$nextTick()
    expect(w.get('[data-test="status-state"]').text()).toBe('Failed')
  })

  it('opens the palette with every group from the ⌘K button', async () => {
    projectInfo.mockResolvedValue({
      php: '8.3',
      laravel: '11',
      connection: 'mysql',
      database: 'app'
    })
    const w = mount(StatusBar)
    await w.get('[data-test="status-commands"]').trigger('click')
    expect(usePalette().state.value.open).toBe(true)
    expect(usePalette().state.value.group).toBeNull()
  })
})

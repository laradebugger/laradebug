import { describe, it, expect, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import TopBar from './TopBar.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'

const getProjectEnv = vi.fn()
function setup(project: boolean, target = 'local', env = 'local') {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  getProjectEnv.mockReset().mockResolvedValue({ env })
  window.electronAPI = new Proxy(
    { getProjectEnv },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
  ) as never
  const projects = useProjectStore()
  if (project) {
    projects.projects = [
      {
        id: 'p1',
        name: 'Laravel',
        path: '/Users/r/Sites/laravel',
        sshConfigs: [{ id: 'r1', label: 'api', host: 'h', user: 'u', environment: 'production' }]
      }
    ] as never
    projects.activeProjectId = 'p1'
    useSessionStore().setActiveProject('p1')
    useSessionStore().setExecutionTarget('p1', target)
  }
  return mount(TopBar, {
    props: { fullscreen: false },
    global: { stubs: { ServiceStatusIndicators: true } }
  })
}

describe('TopBar', () => {
  it('shows the mark, the project with its target and the path', () => {
    const w = setup(true)
    expect(w.find('[aria-label="Laradebug"]').exists()).toBe(true)
    expect(w.get('[data-test="project-button"]').text()).toContain('Laravel')
    expect(w.get('[data-test="project-button"]').text().toLowerCase()).toContain('local')
    expect(w.get('[data-test="project-path"]').text()).toBe('/Users/r/Sites/laravel')
  })
  it('names a remote target in its environment colour', () => {
    const w = setup(true, 'r1')
    const badge = w.get('[data-test="target-badge"]')
    expect(badge.text()).toBe('api')
    expect(badge.classes().join(' ')).toContain('theme-err')
  })
  it('flags a local project whose .env says production, in red', async () => {
    const w = setup(true, 'local', 'production')
    await flushPromises()
    const badge = w.get('[data-test="target-badge"]')
    expect(badge.text()).toBe('production')
    expect(badge.classes().join(' ')).toContain('theme-err')
    expect(getProjectEnv).toHaveBeenCalledWith('/Users/r/Sites/laravel')
  })
  it('says Open a project when none is open, and shows the expander only when collapsed', async () => {
    const w = setup(false)
    expect(w.get('[data-test="project-button"]').text()).toContain('Open a project')
    expect(w.find('[data-test="expand-sidebar"]').exists()).toBe(false)
    useUIStore().toggleSidebar()
    await w.vm.$nextTick()
    expect(w.find('[data-test="expand-sidebar"]').exists()).toBe(true)
  })
  it('opens the project menu from the button', async () => {
    const w = setup(true)
    await w.get('[data-test="project-button"]').trigger('click')
    expect(document.querySelector('[data-test="target"]')).not.toBeNull()
  })
})

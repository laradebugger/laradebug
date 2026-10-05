import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import PreferencesModal from './PreferencesModal.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'

const api = {
  getAppInfo: vi.fn(async () => ({ version: '0.0.26' })),
  updateGetStatus: vi.fn(async () => ({ state: 'not-available' })),
  updateCheck: vi.fn(async () => ({ state: 'checking' }))
}

describe('PreferencesModal', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    window.electronAPI = new Proxy(api, {
      get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {})
    }) as never
  })
  const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
  const navLabels = () =>
    [...document.querySelectorAll('[data-test^="pref-nav-"]')].map(
      (n) => n.textContent?.trim() ?? ''
    )

  it('shows the app pages, and the project pages under its name with their chips', async () => {
    const projects = useProjectStore()
    projects.projects = [
      {
        id: 'p1',
        name: 'Deployer',
        path: '/d',
        lastOpened: '',
        docker: { executionMode: 'sail' },
        sshConfigs: [{ id: 's1' }, { id: 's2' }]
      }
    ] as never
    projects.activeProjectId = 'p1'
    useSettingsStore().openModal()
    const w = mount(PreferencesModal, { attachTo: '#app' })
    await flushPromises()
    expect(navLabels().slice(0, 4)).toEqual(['General', 'Editor', 'Assistant', 'Capture'])
    expect(q('[data-test="pref-project-group"]')?.textContent).toContain('Deployer')
    expect(q('[data-test="pref-nav-environment"]')?.textContent).toContain('sail')
    expect(q('[data-test="pref-nav-remotes"]')?.textContent).toContain('2')
    expect(q('[data-test="pref-version"]')?.textContent).toContain('v0.0.26')
    expect(q('[data-test="pref-update"]')?.textContent).toContain('up to date')
    w.unmount()
  })

  it('switches pages, hides the project group without a project, and Done closes', async () => {
    const s = useSettingsStore()
    s.openModal('capture')
    const w = mount(PreferencesModal, { attachTo: '#app' })
    await flushPromises()
    expect(q('[data-test="pref-project-group"]')).toBeNull()
    expect(q('[data-test="pref-nav-capture"]')?.getAttribute('aria-current')).toBe('page')
    q('[data-test="pref-nav-editor"]')!.click()
    await flushPromises()
    expect(s.page).toBe('editor')
    expect(q('[data-test="pref-reset"]')?.textContent).toContain('Reset Editor to defaults')
    q('[data-test="pref-done"]')!.click()
    await flushPromises()
    expect(s.showModal).toBe(false)
    w.unmount()
  })

  it('has no reset on Remote servers', async () => {
    useProjectStore().projects = [{ id: 'p1', name: 'D', path: '/d', lastOpened: '' }] as never
    useProjectStore().activeProjectId = 'p1'
    useSettingsStore().openModal('remotes')
    const w = mount(PreferencesModal, { attachTo: '#app' })
    await flushPromises()
    expect(q('[data-test="pref-reset"]')).toBeNull()
    w.unmount()
  })
})

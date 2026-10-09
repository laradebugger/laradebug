import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import PreferencesModal from './PreferencesModal.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useConfirm } from '../../composables/useConfirm'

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
    // a row: its current page gets the row's fill, not only brighter text
    expect(q('[data-test="pref-nav-capture"]')?.classList.contains('btn-row')).toBe(true)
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

  it('search shows matching rows by page; a row opens its page and highlights itself', async () => {
    vi.useFakeTimers()
    const s = useSettingsStore()
    s.openModal('general')
    const w = mount(PreferencesModal, { attachTo: '#app' })
    await flushPromises()
    const field = q('[data-test="pref-search"]') as HTMLInputElement
    field.value = 'timeout'
    field.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(q('[data-test="pref-nav-general"]')?.getAttribute('aria-current')).toBeNull()
    const groups = [...document.querySelectorAll('[data-test="pref-result-group"]')]
    expect(groups.map((g) => g.textContent?.trim())).toContain('Capture')
    const row = [...document.querySelectorAll<HTMLElement>('[data-test="pref-result"]')].find((r) =>
      r.textContent?.includes('Execution timeout')
    )!
    row.click()
    await flushPromises()
    expect(s.page).toBe('capture')
    expect(field.value).toBe('')
    expect(q('[data-pref="defaultTimeout"]')?.classList.contains('pref-highlight')).toBe(true)
    vi.advanceTimersByTime(1600)
    await flushPromises()
    expect(q('[data-pref="defaultTimeout"]')?.classList.contains('pref-highlight')).toBe(false)
    vi.useRealTimers()
    w.unmount()
  })

  it('⌘F focuses the search; Esc clears it, a second Esc closes the dialog', async () => {
    const s = useSettingsStore()
    s.openModal('general')
    const w = mount(PreferencesModal, { attachTo: '#app' })
    await flushPromises()
    const field = q('[data-test="pref-search"]') as HTMLInputElement
    q('[data-test="pref-done"]')!.focus()
    q('[data-test="pref-done"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'f', metaKey: true, bubbles: true, cancelable: true })
    )
    expect(document.activeElement).toBe(field)
    field.value = 'port'
    field.dispatchEvent(new Event('input'))
    await flushPromises()
    const esc = () =>
      field.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
    esc()
    await flushPromises()
    expect(field.value).toBe('')
    expect(s.showModal).toBe(true)
    esc()
    await flushPromises()
    expect(s.showModal).toBe(false)
    w.unmount()
  })

  describe('a remote server form being edited', () => {
    beforeEach(() => {
      const projects = useProjectStore()
      projects.projects = [{ id: 'p1', name: 'D', path: '/d', lastOpened: '' }] as never
      projects.activeProjectId = 'p1'
    })
    async function openForm() {
      useSettingsStore().openModal('remotes')
      const w = mount(PreferencesModal, { attachTo: '#app' })
      await flushPromises()
      q('[data-test="remote-add"]')!.click()
      await flushPromises()
      const host = q('input[aria-label="Host"]') as HTMLInputElement
      host.value = 'staging.example.com'
      host.dispatchEvent(new Event('input'))
      await flushPromises()
      return w
    }

    it('Escape goes back to the list wherever focus is, and keeps the dialog open', async () => {
      const w = await openForm()
      ;(document.activeElement as HTMLElement | null)?.blur()
      window.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
      )
      await flushPromises()
      const confirm = useConfirm()
      expect(confirm.current.value?.title).toContain('Discard')
      confirm.answer(true)
      await flushPromises()
      expect(useSettingsStore().showModal).toBe(true)
      expect(q('[data-test="remote-add"]')).not.toBeNull()
      w.unmount()
    })

    it('Done asks before dropping the form, and stays when told no', async () => {
      const w = await openForm()
      const confirm = useConfirm()
      q('[data-test="pref-done"]')!.click()
      await flushPromises()
      expect(confirm.current.value?.title).toContain('Discard')
      confirm.answer(false)
      await flushPromises()
      expect(useSettingsStore().showModal).toBe(true)
      expect(q('input[aria-label="Host"]')).not.toBeNull()
      q('[data-test="pref-nav-general"]')!.click()
      await flushPromises()
      confirm.answer(true)
      await flushPromises()
      expect(useSettingsStore().page).toBe('general')
      w.unmount()
    })
  })
})

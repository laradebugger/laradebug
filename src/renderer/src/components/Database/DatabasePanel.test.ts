import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import DatabasePanel from './DatabasePanel.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useProjectStore } from '../../stores/projectStore'

describe('DatabasePanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    // Anything the panel's children subscribe to (AI listeners…) is a no-op here
    window.electronAPI = new Proxy(
      {
        databaseGetConnectionInfo: vi.fn(async () => ({ driver: 'sqlite', database: 'app' })),
        databaseGetTables: vi.fn(async () => [{ name: 'users' }]),
        databaseGetAvailableConnections: vi.fn(async () => ({
          default: 'sqlite',
          connections: []
        })),
        saveDatabaseLayout: vi.fn(async () => {}),
        getDatabaseLayout: vi.fn(async () => null)
      },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    useProjectStore().projects = [{ id: 'p1', name: 'A', path: '/a' }] as never
    useProjectStore().activeProjectId = 'p1'
    useDatabaseStore().openPanel()
  })

  it('has the 34 px header with the chip and the four buttons; collapse keeps only the header', async () => {
    const s = useDatabaseStore()
    const w = mount(DatabasePanel)
    const header = w.get('[data-test="database-header"]')
    expect(header.classes()).toContain('h-[var(--panel-header)]')
    expect(header.text()).toContain('Database')
    expect(w.find('[data-test="database-body"]').exists()).toBe(true)
    await header.get('[data-test="collapse"]').trigger('click')
    expect(s.view).toBe('collapsed')
    expect(w.find('[data-test="database-body"]').exists()).toBe(false)
    await header.get('[data-test="expand"]').trigger('click')
    expect(s.view).toBe('expanded')
    await header.get('[data-test="close"]').trigger('click')
    expect(s.isOpen).toBe(false)
    w.unmount()
  })

  it('has an Activity button in the header that opens the tab', async () => {
    const s = useDatabaseStore()
    const w = mount(DatabasePanel)
    await w.get('[data-test="open-activity"]').trigger('click')
    expect(s.activeTab?.kind).toBe('activity')
    w.unmount()
  })
})

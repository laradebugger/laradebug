import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import TabsRow from './TabsRow.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newTableTab, newSqlTab } from '../../stores/database/tabs'

describe('TabsRow', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    const users = newTableTab('users')
    users.pendingDeletes.add('{"id":1}')
    users.pendingDeletes.add('{"id":2}')
    s.tabs = [
      users,
      newSqlTab('select count(*) from deployments where status = 1'),
      newTableTab('sites')
    ]
    s.activeTabId = s.tabs[1].id
  })

  it('lists the tabs with titles, the edits chip, the active underline, and closes on ×', async () => {
    const s = useDatabaseStore()
    const close = vi.spyOn(s, 'closeTab').mockResolvedValue(true)
    const w = mount(TabsRow)
    const tabs = w.findAll('[data-test="db-tab"]')
    expect(tabs).toHaveLength(3)
    expect(tabs[0].text()).toContain('users')
    expect(tabs[0].text()).toContain('2 edits')
    expect(tabs[1].text()).toContain('select count(*) from dep …')
    expect(tabs[1].attributes('aria-selected')).toBe('true')
    await tabs[2].trigger('click')
    expect(s.activeTabId).toBe(s.tabs[2].id)
    await tabs[0].get('[data-test="close-tab"]').trigger('click')
    expect(close).toHaveBeenCalledWith(s.tabs[0].id)
    await tabs[0].trigger('mousedown', { button: 1 })
    expect(close).toHaveBeenCalledTimes(2)
    w.unmount()
  })

  it('the + menu opens a SQL tab', async () => {
    const s = useDatabaseStore()
    const w = mount(TabsRow)
    await w.get('[data-test="new-tab"]').trigger('click')
    await nextTick()
    document.querySelector<HTMLElement>('#overlays [data-test="new-sql"]')!.click()
    expect(s.tabs).toHaveLength(4)
    expect(s.activeTab?.kind).toBe('sql')
    w.unmount()
  })

  it('the + menu opens the one Activity tab and then disables the entry', async () => {
    const s = useDatabaseStore()
    const w = mount(TabsRow)
    await w.get('[data-test="new-tab"]').trigger('click')
    await nextTick()
    document.querySelector<HTMLElement>('#overlays [data-test="new-activity"]')!.click()
    expect(s.activeTab?.kind).toBe('activity')
    await w.get('[data-test="new-tab"]').trigger('click')
    await nextTick()
    expect(
      document.querySelector<HTMLButtonElement>('#overlays [data-test="new-activity"]')!.disabled
    ).toBe(true)
    w.unmount()
  })

  it('I9: closing a tab with × leaves focus inside the drawer, not on body', async () => {
    document.body.innerHTML =
      '<div id="app"><div data-test="database-panel" tabindex="-1"><div id="row"></div></div></div><div id="overlays"></div>'
    const w = mount(TabsRow, { attachTo: '#row' }) // the real closeTab: the tab's × goes away
    const close = w.findAll('[data-test="db-tab"]')[1].get('[data-test="close-tab"]')
    ;(close.element as HTMLElement).focus()
    await close.trigger('click')
    await nextTick()
    expect(document.activeElement).not.toBe(document.body)
    expect(document.activeElement?.closest('[data-test="database-panel"]')).not.toBeNull()
    w.unmount()
  })
})

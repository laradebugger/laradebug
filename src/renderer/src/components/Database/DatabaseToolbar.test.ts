import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import DatabaseToolbar from './DatabaseToolbar.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newTableTab } from '../../stores/database/tabs'

describe('DatabaseToolbar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    const tab = newTableTab('deployments')
    tab.loaded = true
    tab.columns = [{ name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }]
    tab.rows = [{ id: 1 }]
    tab.totalRows = 1284
    tab.ms = 12
    tab.lastSql = 'select * from deployments'
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('names the table with its size, offers the edit actions, counts filters, and opens SQL', async () => {
    const s = useDatabaseStore()
    const w = mount(DatabaseToolbar)
    expect(w.get('[data-test="toolbar"]').classes()).toContain('h-[34px]')
    const text = w.get('[data-test="toolbar"]').text().replace(/\s+/g, ' ')
    expect(text).toContain('deployments')
    expect(text).toContain('1,284 rows · 12 ms')
    expect(w.find('[data-test="commit"]').exists()).toBe(false)
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await w.vm.$nextTick()
    expect(w.get('[data-test="commit"]').text()).toContain('Commit 1')
    expect(w.get('[data-test="duplicate"]').attributes('disabled')).toBeDefined()
    s.filters.push({ column: 'id', operator: '=', value: '1' })
    await w.vm.$nextTick()
    expect(w.get('[data-test="filters"]').text()).toContain('Filters')
    // filters set: the button is on (a toggle reads aria-pressed; a class alone gave no hover)
    expect(w.get('[data-test="filters"]').attributes('aria-pressed')).toBe('true')
    expect(w.get('[data-test="filters"]').classes()).toContain('btn-toggle')
    expect(w.get('[data-test="filter-count"]').text()).toBe('1')
    const openSql = vi.spyOn(s, 'openSql')
    await w.get('[data-test="open-sql"]').trigger('click')
    expect(openSql).toHaveBeenCalledWith('select * from deployments')
  })

  it('says read-only for a table without a primary key', () => {
    const s = useDatabaseStore()
    s.columns = [{ name: 'a', type: 'text', nullable: true, default: null, isPrimary: false }]
    const w = mount(DatabaseToolbar)
    expect(w.text()).toContain('read-only')
    expect(w.find('[data-test="insert"]').exists()).toBe(false)
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import TablesColumn from './TablesColumn.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { formatCount } from '../../utils/formatCount'

describe('TablesColumn', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    s.tables = [
      { name: 'cache' },
      { name: 'deployments', rowCount: 1284, references: ['sites'] },
      { name: 'sites', rowCount: 31, references: ['servers'] },
      { name: 'users', rowCount: 38000, references: [] }
    ] as never
    s.pinned = ['deployments']
    s.recent = ['sites', 'deployments']
  })

  it('shows Pinned, Recent (unpinned only) and All with counts and the FK hint', () => {
    const w = mount(TablesColumn)
    const sections = w.findAll('[data-test="section"]')
    const rowsOf = (i: number) =>
      sections[i].findAll('[data-test="table-row"]').map((r) => r.attributes('data-table'))
    expect(sections[0].text()).toContain('Pinned')
    expect(rowsOf(0)).toEqual(['deployments'])
    expect(sections[1].text()).toContain('Recent')
    expect(rowsOf(1)).toEqual(['sites'])
    expect(sections[2].text()).toContain('All · 4')
    expect(rowsOf(2)).toHaveLength(4)
    expect(w.text()).toContain('1,284')
    expect(w.text()).toContain('38k')
    expect(w.text()).toContain('→ sites')
  })

  it('filters the list, opens a table on click, pins from the context menu', async () => {
    const s = useDatabaseStore()
    const open = vi.spyOn(s, 'openTable').mockResolvedValue()
    const w = mount(TablesColumn)
    await w.get('[data-test="filter-tables"]').setValue('dep')
    expect(w.findAll('[data-test="table-row"]').map((r) => r.text())).toEqual(
      expect.arrayContaining([expect.stringContaining('deployments')])
    )
    expect(w.text()).not.toContain('cache')
    await w.get('[data-test="table-row"][data-table="deployments"]').trigger('click')
    expect(open).toHaveBeenCalledWith('deployments')
    await w.get('[data-test="table-row"][data-table="deployments"]').trigger('contextmenu')
    const unpin = [...document.querySelectorAll<HTMLElement>('button')].find((b) =>
      /Unpin/.test(b.textContent ?? '')
    )!
    unpin.click()
    expect(s.pinned).toEqual([])
    w.unmount()
  })

  it('formats counts', () => {
    expect(formatCount(undefined)).toBe('—')
    expect(formatCount(1284)).toBe('1,284')
    expect(formatCount(38000)).toBe('38k')
    expect(formatCount(1_200_000)).toBe('1.2M')
  })

  it('marks the matching characters of a filtered name', async () => {
    const w = mount(TablesColumn)
    await w.get('[data-test="filter-tables"]').setValue('ploy')
    const name = w.get('[data-test="table-row"][data-table="deployments"] [data-test="table-name"]')
    expect(name.find('.table-match').text()).toBe('ploy')
    expect(w.findAll('[data-test="section"]').at(-1)!.text()).toContain('All · 1 of 4')
  })
})

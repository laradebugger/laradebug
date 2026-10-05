import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import GridFooter from './GridFooter.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newTableTab } from '../../stores/database/tabs'

describe('GridFooter', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    const tab = newTableTab('deployments')
    tab.loaded = true
    tab.totalRows = 1284
    tab.page = 3
    tab.perPage = 50
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('says the range without filters, the match count with them, pages, and sets the page size', async () => {
    const s = useDatabaseStore()
    const setLimit = vi.spyOn(s, 'setLimit')
    const w = mount(GridFooter)
    expect(w.get('[data-test="range"]').text().replace(/\s+/g, ' ')).toBe('1,284 rows · 101–150')
    s.filters.push({ column: 'id', operator: '>', value: '1' })
    await nextTick()
    expect(w.get('[data-test="range"]').text().replace(/\s+/g, ' ')).toBe(
      '1,284 of 1,284 match · 101–150'
    )
    await w.get('[data-test="next-page"]').trigger('click')
    expect(s.currentPage).toBe(4)
    await w.get('[data-test="per-page"]').trigger('click')
    await nextTick()
    document.querySelector<HTMLElement>('#overlays [data-test="per-page-100"]')!.click()
    expect(setLimit).toHaveBeenCalledWith(100)
    w.unmount()
  })

  it('I10: the page number is an input — a typed page is set on Enter and clamped', async () => {
    const s = useDatabaseStore()
    const w = mount(GridFooter)
    const input = w.get('[data-test="page-input"]')
    expect((input.element as HTMLInputElement).value).toBe('3')
    await input.setValue('12')
    await input.trigger('keydown.enter')
    expect(s.currentPage).toBe(12)
    await input.setValue('999')
    await input.trigger('change')
    expect(s.currentPage).toBe(26) // the last page of 1,284 rows at 50
  })

  it('Export CSV calls the store and reads Exporting… meanwhile', async () => {
    const s = useDatabaseStore()
    const exportCsv = vi.spyOn(s, 'exportCsv').mockResolvedValue()
    const w = mount(GridFooter)
    await w.get('[data-test="export-csv"]').trigger('click')
    expect(exportCsv).toHaveBeenCalledTimes(1)
    s.exporting = true
    await nextTick()
    expect(w.get('[data-test="export-csv"]').text()).toContain('Exporting…')
    expect(w.get('[data-test="export-csv"]').attributes('disabled')).toBeDefined()
  })
})

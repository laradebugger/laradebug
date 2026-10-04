import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import FilterBar from './FilterBar.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newTableTab } from '../../stores/database/tabs'

describe('FilterBar', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    const tab = newTableTab('deployments')
    tab.loaded = true
    tab.columns = [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
      { name: 'status', type: 'varchar', nullable: true, default: null, isPrimary: false }
    ]
    tab.filters = [{ column: 'status', operator: '=', value: 'failed' }]
    tab.showFilters = true
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('shows a chip per filter, removes on ×, adds on Enter, clears all', async () => {
    const s = useDatabaseStore()
    const apply = vi.spyOn(s, 'applyFilters').mockResolvedValue()
    const w = mount(FilterBar)
    const chip = w.get('[data-test="filter-chip"]')
    const chipText = chip.text().replace(/\s+/g, ' ').trim()
    expect(chipText).toContain('status')
    expect(chipText).toContain('failed')
    expect(chipText.endsWith('×')).toBe(true)
    await w.get('[data-test="add-column"]').setValue('id')
    await w.get('[data-test="add-operator"]').setValue('>')
    await w.get('[data-test="add-value"]').setValue('100')
    await w.get('[data-test="add-value"]').trigger('keydown.enter')
    expect(s.filters).toEqual([
      { column: 'status', operator: '=', value: 'failed' },
      { column: 'id', operator: '>', value: '100' }
    ])
    expect(apply).toHaveBeenCalledTimes(1)
    await chip.get('[data-test="remove-filter"]').trigger('click')
    expect(s.filters).toEqual([{ column: 'id', operator: '>', value: '100' }])
    const clear = vi.spyOn(s, 'clearFilters')
    await w.get('[data-test="clear-filters"]').trigger('click')
    expect(clear).toHaveBeenCalled()
  })

  it('an operator without a value hides the value box and adds on Enter there, with no value sent', async () => {
    const s = useDatabaseStore()
    vi.spyOn(s, 'applyFilters').mockResolvedValue()
    const w = mount(FilterBar)
    await w.get('[data-test="add-operator"]').setValue('is null')
    expect(w.find('[data-test="add-value"]').exists()).toBe(false)
    await w.get('[data-test="add-operator"]').trigger('keydown.enter')
    expect(s.filters[1]).toEqual({ column: 'id', operator: 'is null', value: undefined })
  })
})

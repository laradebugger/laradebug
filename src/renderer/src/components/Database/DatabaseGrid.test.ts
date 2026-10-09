import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import DatabaseGrid from './DatabaseGrid.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newTableTab } from '../../stores/database/tabs'

describe('DatabaseGrid', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveDatabaseLayout: vi.fn(async () => {}) } as never
    const s = useDatabaseStore()
    const tab = newTableTab('deployments')
    tab.loaded = true
    tab.columns = [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
      { name: 'site_id', type: 'int', nullable: true, default: null, isPrimary: false }
    ]
    tab.foreignKeys = new Map([
      ['site_id', { column: 'site_id', referencedTable: 'sites', referencedColumn: 'id' }]
    ])
    tab.fkLabels = { site_id: { '12': 'tbc.rtw.dev' } }
    tab.rows = [
      { id: 1, site_id: 12 },
      { id: 2, site_id: 13 }
    ]
    tab.totalRows = 2
    tab.pendingDeletes.add('{"id":2}')
    tab.pendingUpdates.set('{"id":1}', {
      type: 'update',
      primaryKey: { id: 1 },
      edits: { site_id: { column: 'site_id', originalValue: 12, newValue: '14', isNull: false } }
    })
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('has a marker column — ● edited, ✕ deleted — and the FK hint in the header', () => {
    const w = mount(DatabaseGrid)
    const header = w.get('thead').text().replace(/\s+/g, ' ')
    expect(header).toContain('site_id')
    expect(header).toContain('→ sites')
    const markers = w.findAll('[data-test="row-marker"]').map((m) => m.text().trim())
    expect(markers).toEqual(['●', '✕'])
  })

  it('renders a labelled FK cell as id · label in the accent, and an unlabelled one as the id', async () => {
    const w = mount(DatabaseGrid)
    let cells = w.findAll('[data-test="fk-cell"]')
    expect(cells[0].text().replace(/\s+/g, ' ')).toBe('14') // the pending edit, no label for 14
    expect(cells[1].text().replace(/\s+/g, ' ')).toBe('13')
    // a foreign key reads as something you can follow: an accent link
    expect(cells[1].get('button').attributes('data-tone')).toBe('accent')
    const s = useDatabaseStore()
    s.pendingUpdates = new Map()
    await w.vm.$nextTick()
    cells = w.findAll('[data-test="fk-cell"]')
    expect(cells[0].text().replace(/\s+/g, ' ')).toBe('12 · tbc.rtw.dev')
  })

  it('colours strings green, numbers orange and timestamps grey', () => {
    const s = useDatabaseStore()
    const tab = s.tableTab!
    tab.columns = [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
      { name: 'name', type: 'varchar', nullable: true, default: null, isPrimary: false },
      { name: 'created_at', type: 'datetime', nullable: true, default: null, isPrimary: false },
      { name: 'note', type: 'text', nullable: true, default: null, isPrimary: false }
    ]
    tab.foreignKeys = new Map()
    tab.pendingUpdates = new Map()
    tab.pendingDeletes = new Set()
    tab.rows = [
      { id: 1, name: 'Sally', created_at: '2026-10-03 22:14:00', note: '2026-10-03 22:14' }
    ]
    const w = mount(DatabaseGrid)
    const cells = w.findAll('tbody td span.truncate')
    expect(cells[0].classes()).toContain('pv-num')
    expect(cells[1].classes()).toContain('pv-str')
    expect(cells[2].classes()).toContain('theme-text-secondary')
    expect(cells[3].classes()).toContain('theme-text-secondary') // date-shaped text, grey too
  })
})

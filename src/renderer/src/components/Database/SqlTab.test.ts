import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import SqlTab from './SqlTab.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { newSqlTab } from '../../stores/database/tabs'

vi.mock('@guolao/vue-monaco-editor', () => ({
  VueMonacoEditor: {
    props: ['value'],
    emits: ['update:value'],
    template:
      '<textarea data-test="sql-editor" :value="value" @input="$emit(\'update:value\', $event.target.value)" />'
  }
}))

describe('SqlTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    // the AI composable subscribes to listeners the drawer does not need here
    window.electronAPI = new Proxy(
      { saveDatabaseLayout: vi.fn(async () => {}) },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    const s = useDatabaseStore()
    const tab = newSqlTab('select 1 as n')
    tab.result = {
      columns: ['n'],
      rows: [{ n: 1 }],
      total: 1,
      page: 1,
      perPage: 0,
      executionTime: 7,
      sql: 'select 1 as n'
    }
    tab.ms = 7
    s.tabs = [tab]
    s.activeTabId = tab.id
  })

  it('shows the tag, the row count and time, runs on the button, and tags a write', async () => {
    const s = useDatabaseStore()
    const run = vi.spyOn(s, 'executeRawSql').mockResolvedValue()
    const w = mount(SqlTab)
    const toolbar = w.get('[data-test="sql-toolbar"]').text().replace(/\s+/g, ' ')
    expect(toolbar).toContain('SQL')
    expect(toolbar).toContain('1 row · 7 ms')
    expect(w.get('[data-test="statement-kind"]').text()).toBe('read-only')
    await w.get('[data-test="run"]').trigger('click')
    expect(run).toHaveBeenCalledTimes(1)
    await w.get('[data-test="sql-editor"]').setValue('update users set a = 1')
    expect(s.rawSql).toBe('update users set a = 1')
    expect(w.get('[data-test="statement-kind"]').text()).toBe('write')
    expect(w.get('tbody').text()).toContain('1')
  })

  it('formats the query', async () => {
    const s = useDatabaseStore()
    s.setRawSql('select a,b from t where x=1')
    const w = mount(SqlTab)
    await w.get('[data-test="format"]').trigger('click')
    expect(s.rawSql).toContain('SELECT')
    expect(s.rawSql).toContain('\n')
  })

  it('Explain shows the plan in the grid with a way back; a write statement cannot be explained', async () => {
    const s = useDatabaseStore()
    const explain = vi.spyOn(s, 'explainActive').mockImplementation(async () => {
      s.sqlTab!.explain = {
        columns: ['detail'],
        rows: [{ detail: 'SCAN users' }],
        total: 1,
        page: 1,
        perPage: 1,
        executionTime: 3,
        sql: 'EXPLAIN QUERY PLAN select 1 as n'
      }
    })
    const w = mount(SqlTab)
    await w.get('[data-test="explain"]').trigger('click')
    expect(explain).toHaveBeenCalledTimes(1)
    await w.vm.$nextTick()
    const toolbar = w.get('[data-test="sql-toolbar"]').text().replace(/\s+/g, ' ')
    expect(toolbar.startsWith('Explain')).toBe(true)
    expect(toolbar).toContain('1 row · 3 ms')
    expect(w.get('tbody').text()).toContain('SCAN users')
    await w.get('[data-test="back-to-result"]').trigger('click')
    expect(s.sqlTab?.explain).toBeNull()
    expect(w.get('tbody').text()).toContain('1')
    await w.get('[data-test="sql-editor"]').setValue('delete from users')
    expect(w.get('[data-test="explain"]').attributes('disabled')).toBeDefined()
  })
  it('shows the newest proposal under the editor and applies it to the query; the AI dialog is gone', async () => {
    const s = useDatabaseStore()
    const tab = s.sqlTab!
    tab.proposals = [{ ask: 'two', explanation: 'Two instead.', sql: 'select 2 as n', at: '' }]
    tab.shown = 0
    const run = vi.spyOn(s, 'executeRawSql').mockResolvedValue()
    const w = mount(SqlTab)
    expect(w.find('[title="AI SQL assistant"]').exists()).toBe(false)
    expect(w.get('[data-test="proposal-card"]').text()).toContain('Two instead.')
    await w.get('[data-test="proposal-apply"]').trigger('click')
    expect(s.rawSql).toBe('select 2 as n')
    expect(run).not.toHaveBeenCalled()
    expect(tab.shown).toBeNull()
    tab.shown = 0
    await w.vm.$nextTick()
    await w.get('[data-test="proposal-apply-run"]').trigger('click')
    expect(run).toHaveBeenCalledTimes(1)
  })
})

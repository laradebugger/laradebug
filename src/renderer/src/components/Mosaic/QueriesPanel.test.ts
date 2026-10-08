import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import QueriesPanel from './QueriesPanel.vue'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useAIStore } from '../../stores/aiStore'
import { errorResult } from '../../stores/sessionStore'

const queries = [
  {
    query: 'select *\n  from "users" where "id" = ?',
    bindings: [1],
    time: 5.46,
    connection: 'mysql',
    origin: { line: 3, block: 2 }
  },
  {
    query: 'select * from "sites"',
    bindings: [],
    time: 0.28,
    connection: 'mysql',
    origin: { line: 7, block: null }
  },
  { query: 'select 1', bindings: [], time: 0.1, connection: 'mysql' }
]

describe('QueriesPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('shows one line per query with the time, the origin and the squashed SQL, and the total', () => {
    const w = mount(QueriesPanel, { props: { queries } })
    const rows = w.findAll('[data-test="query-row"]')
    expect(rows).toHaveLength(3)
    expect(rows[0].text()).toContain('5.46 ms')
    expect(rows[0].text()).toContain('#2')
    expect(rows[0].text()).toContain('select * from "users" where "id" = ?')
    expect(rows[1].text()).toContain('line 7')
    expect(rows[2].find('[data-test="trace-chip"]').exists()).toBe(false)
    expect(w.get('[data-test="panel-header"]').text()).toContain('5.84 ms')
  })

  it('opens a row to the formatted SQL with bindings and connection', async () => {
    const w = mount(QueriesPanel, { props: { queries } })
    await w.findAll('[data-test="query-row"]')[0].get('button').trigger('click')
    const open = w.get('[data-test="query-open"]')
    expect(open.text()).toContain('Bindings')
    expect(open.text()).toContain('mysql')
    expect(open.text()).toMatch(/from\s+"users"/)
  })

  it('Open in Database opens a SQL tab with the bindings inlined, unrun; Explain runs the plan', async () => {
    const db = useDatabaseStore()
    const openPanel = vi.spyOn(db, 'openPanel')
    const openSql = vi.spyOn(db, 'openSql')
    const explain = vi.spyOn(db, 'explainActive').mockResolvedValue()
    const w = mount(QueriesPanel, { props: { queries } })
    await w.findAll('[data-test="query-row"]')[0].get('button').trigger('click')
    const open = w.get('[data-test="query-open"]')
    await open.get('[data-test="open-in-database"]').trigger('click')
    expect(openPanel).toHaveBeenCalled()
    expect(openSql).toHaveBeenCalledWith(expect.stringMatching(/where\s+"id"\s*=\s*1/))
    expect(explain).not.toHaveBeenCalled()
    await open.get('[data-test="explain-query"]').trigger('click')
    expect(explain).toHaveBeenCalledTimes(1)
  })

  it('opens the panel and marks the matching rows when a trace points at it', async () => {
    useMosaicStore().setCollapsed('p1', 'queries', true)
    const w = mount(QueriesPanel, { props: { queries } })
    expect(w.findAll('[data-test="query-row"]')).toHaveLength(0)
    useMosaicStore().follow({ kind: 'queries', line: 3, block: 2 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const rows = w.findAll('[data-test="query-row"]')
    expect(rows).toHaveLength(3)
    expect(rows[0].classes()).toContain('trace-hit')
    expect(rows[1].classes()).not.toContain('trace-hit')
  })

  it('lights the rows of a hovered origin', async () => {
    const w = mount(QueriesPanel, { props: { queries } })
    useMosaicStore().setHover({ line: 7, block: null })
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="query-row"]')[1].classes()).toContain('trace-hit')
  })

  it('lights the rows of a hovered line whatever their block — the editor hovers by line', async () => {
    const w = mount(QueriesPanel, { props: { queries } })
    useMosaicStore().setHover({ line: 3, block: null })
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="query-row"]')[0].classes()).toContain('trace-hit')
  })

  it('is off with a switch when SQL capture is off', async () => {
    const w = mount(QueriesPanel, { props: { queries, off: true } })
    expect(w.text()).toContain('not captured this run')
    await w.get('[data-test="capture-switch"]').trigger('change')
    expect(w.emitted('toggleCapture')).toHaveLength(1)
  })

  it('numbers and ? in SQL take the value colour, not the accent (ink reads as text in light)', () => {
    const w = mount(QueriesPanel, {
      props: {
        queries: [{ query: 'select * from t where id = ? limit 5', bindings: [1], time: 1 }]
      }
    })
    const spans = w.findAll('[data-test="query-row"] span span')
    const cls = (text: string) => spans.find((x) => x.text() === text)?.classes() ?? []
    expect(cls('5')).toContain('theme-hl-key')
    expect(cls('?')).toContain('theme-hl-key')
    expect(cls('5')).not.toContain('theme-accent')
  })

  it('numbers the rows, shows the time as text and colours the SQL keywords', () => {
    const w = mount(QueriesPanel, { props: { queries } })
    const rows = w.findAll('[data-test="query-row"]')
    expect(rows.map((r) => r.get('[data-test="query-index"]').text())).toEqual(['1', '2', '3'])
    const time = rows[0].get('[data-test="query-time"]')
    expect(time.text()).toBe('5.46 ms')
    expect(time.classes().join(' ')).not.toContain('bg-')
    expect(rows[0].findAll('[data-test="sql-kw"]').map((k) => k.text())).toEqual([
      'select',
      'from',
      'where'
    ])
  })

  it('colours a slow query time with the warning colour', () => {
    const w = mount(QueriesPanel, {
      props: { queries: [{ query: 'select 1', bindings: [], time: 240 }] }
    })
    expect(w.get('[data-test="query-time"]').classes().join(' ')).toContain('theme-warn')
  })
  it('gives a row an Ask when the panel knows the run, attaching that query', async () => {
    const result = {
      ...errorResult(''),
      status: 'ok' as const,
      runId: 'run_q',
      sqlQueries: queries
    }
    const w = mount(QueriesPanel, { props: { queries, result } })
    const asks = w.findAll('[data-test="ask"]')
    expect(asks).toHaveLength(3)
    await asks[1].trigger('click')
    expect(useAIStore().focused[0].attachment).toMatchObject({
      kind: 'query',
      runId: 'run_q',
      index: 1,
      query: { query: 'select * from "sites"' }
    })
    // the row did not open
    expect(w.find('[data-test="query-open"]').exists()).toBe(false)
    expect(mount(QueriesPanel, { props: { queries } }).findAll('[data-test="ask"]')).toHaveLength(0)
  })

  it('a query reported through ray() or ds() says so, instead of a line chip', () => {
    const w = mount(QueriesPanel, {
      props: {
        queries: [
          queries[0],
          { query: 'select 2', bindings: [], time: 0.2, source: 'ray' as const },
          { query: 'select 3', bindings: [], time: 0.2, source: 'laradumps' as const }
        ]
      }
    })
    const rows = w.findAll('[data-test="query-row"]')
    expect(rows[0].find('[data-test="query-source"]').exists()).toBe(false)
    expect(rows[1].get('[data-test="query-source"]').text()).toBe('ray')
    expect(rows[2].get('[data-test="query-source"]').text()).toBe('ds')
  })
})

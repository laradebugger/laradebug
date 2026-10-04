import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import QueriesPanel from './QueriesPanel.vue'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'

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
    expect(w.get('[data-test="panel-header"]').text()).toContain('5.84 ms total')
  })

  it('opens a row to the formatted SQL with bindings and connection', async () => {
    const w = mount(QueriesPanel, { props: { queries } })
    await w.findAll('[data-test="query-row"]')[0].get('button').trigger('click')
    const open = w.get('[data-test="query-open"]')
    expect(open.text()).toContain('Bindings')
    expect(open.text()).toContain('mysql')
    expect(open.text()).toMatch(/from\s+"users"/)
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

  it('is off with a switch when SQL capture is off', async () => {
    const w = mount(QueriesPanel, { props: { queries, off: true } })
    expect(w.text()).toContain('not captured this run')
    await w.get('[data-test="capture-switch"]').trigger('change')
    expect(w.emitted('toggleCapture')).toHaveLength(1)
  })

  it('sizes the timing pill to its text, inside a fixed column so the SQL stays aligned', () => {
    const w = mount(QueriesPanel, { props: { queries } })
    const pill = w.findAll('[data-test="query-time"]')[0]
    expect(pill.classes()).not.toContain('w-16')
    expect(pill.element.parentElement?.classList.contains('w-16')).toBe(true)
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { isProxy } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import AskLine from './AskLine.vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { newSqlTab } from '../../stores/database/tabs'

const api = {
  aiProposeSql: vi.fn(async () => ({ explanation: 'ok', sql: 'select 2' })),
  databaseGetColumns: vi.fn(async () => [
    { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }
  ]),
  databaseGetForeignKeys: vi.fn(async () => []),
  saveDatabaseLayout: vi.fn(async () => {})
}

describe('AskLine', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.aiProposeSql.mockClear()
    window.electronAPI = new Proxy(api, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'P', path: '/proj' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('names the tables the query touches, sends the ask with their shape and the history, and shows the count of earlier asks', async () => {
    const db = useDatabaseStore()
    db.setProjectPath('/proj')
    db.tables = [{ name: 'deployments', rowCount: 3 }, { name: 'sites' }, { name: 'users' }]
    const tab = newSqlTab('select * from deployments d join sites s on s.id = d.site_id')
    tab.proposals = [{ ask: 'earlier one', explanation: '', sql: null, at: '' }]
    db.tabs = [tab]
    db.activeTabId = tab.id
    // as in the app: the tab comes out of the store (reactive), one description is already cached
    useAIStore().setSchema({
      table: 'sites',
      columns: [],
      foreignKeys: [],
      rowCount: null,
      timestamps: []
    })
    const live = db.tabs[0] as typeof tab
    const w = mount(AskLine, { props: { tab: live }, attachTo: '#app' })
    expect(w.findAll('[data-test="ask-table"]').map((c) => c.text())).toEqual([
      'deployments',
      'sites'
    ])
    expect(w.get('[data-test="ask-earlier"]').text()).toContain('1 earlier')
    const input = w.get('[data-test="ask-input"]')
    await input.setValue('only failed')
    await input.trigger('keydown', { key: 'Enter' })
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    expect(api.aiProposeSql).toHaveBeenCalledTimes(1)
    const req = (api.aiProposeSql.mock.calls as unknown as unknown[][])[0][0] as {
      ask: string
      sql: string
      tables: { table: string; columns: unknown[] }[]
      earlier: unknown[]
    }
    expect(req.ask).toBe('only failed')
    expect(req.sql).toBe(live.sql)
    expect(req.tables.map((t) => t.table).sort()).toEqual(['deployments', 'sites'])
    expect(req.earlier).toHaveLength(1)
    // what crosses IPC is plain data: a reactive proxy cannot be cloned
    for (const t of req.tables) {
      expect(isProxy(t)).toBe(false)
      expect(isProxy(t.columns)).toBe(false)
    }
    expect(isProxy(req.earlier)).toBe(false)
    expect(useAIStore().schema.deployments).toBeDefined()
    expect((input.element as HTMLTextAreaElement | HTMLInputElement).value).toBe('')
    expect(live.proposals[0]).toMatchObject({ ask: 'only failed', sql: 'select 2' })
  })

  it('is disabled without a connection', async () => {
    useProjectStore().activeProjectId = null as never
    await new Promise((r) => setTimeout(r, 0))
    const tab = newSqlTab('select 1')
    const w = mount(AskLine, { props: { tab } })
    expect(w.get('[data-test="ask-input"]').attributes('disabled')).toBeDefined()
    expect(w.text()).toContain('No database connection')
  })
  it('sends one ask when Enter comes twice while the tables are being described', async () => {
    const db = useDatabaseStore()
    db.setProjectPath('/proj')
    db.tables = [{ name: 'users' }]
    const tab = newSqlTab('select * from users')
    db.tabs = [tab]
    db.activeTabId = tab.id
    const live = db.tabs[0] as typeof tab
    // the describe hangs until both Enters have landed
    let release!: (v: unknown) => void
    api.databaseGetColumns.mockImplementationOnce(() => new Promise((r) => (release = r)) as never)
    const w = mount(AskLine, { props: { tab: live } })
    const input = w.get('[data-test="ask-input"]')
    await input.setValue('a')
    await input.trigger('keydown', { key: 'Enter' })
    await new Promise((r) => setTimeout(r, 0))
    ;(input.element as HTMLInputElement).disabled = false // a real user can still press Enter mid-flight
    await input.setValue('b')
    await input.trigger('keydown', { key: 'Enter' })
    await new Promise((r) => setTimeout(r, 0))
    release([])
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    expect(api.aiProposeSql).toHaveBeenCalledTimes(1)
  })
})

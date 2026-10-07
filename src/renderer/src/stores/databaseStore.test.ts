import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDatabaseStore } from './databaseStore'
import { useProjectStore } from './projectStore'
import { useNoticeStore } from './noticeStore'
import { useSessionStore } from './sessionStore'
import { nextTick } from 'vue'

const confirm = vi.hoisted(() => ({ answer: true }))
vi.mock('../composables/useConfirm', () => ({
  useConfirm: () => ({ ask: vi.fn(async () => confirm.answer) })
}))

const page = (rows: Record<string, unknown>[]) => ({
  columns: ['id', 'name'],
  rows,
  total: rows.length,
  page: 1,
  perPage: 50,
  executionTime: 2,
  sql: 'select *'
})
const columns = [
  { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
  { name: 'name', type: 'varchar', nullable: true, default: null, isPrimary: false }
]

function api(overrides: Record<string, unknown> = {}) {
  const a = {
    databaseGetTables: vi.fn(async () => [{ name: 'users' }, { name: 'sites' }]),
    databaseGetConnectionInfo: vi.fn(async () => ({ driver: 'sqlite', database: 'app' })),
    databaseGetColumns: vi.fn(async () => columns),
    databaseGetForeignKeys: vi.fn(async () => []),
    databaseGetData: vi.fn(async (_p: string, table: string) => page([{ id: 1, name: table }])),
    databaseCommitChanges: vi.fn(async () => ({ success: true, errors: [] })),
    databaseExecuteRaw: vi.fn(async () => page([{ id: 7, name: 'raw' }])),
    getDatabaseLayout: vi.fn(async () => null),
    saveDatabaseLayout: vi.fn(async () => {}),
    databaseExportCsv: vi.fn(async () => ({ path: null, rows: 0, capped: false })),
    ...overrides
  }
  window.electronAPI = a as never
  return a
}

async function flush() {
  await new Promise((r) => setTimeout(r, 0))
}

describe('databaseStore tabs', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    confirm.answer = true
    useProjectStore().activeProjectId = 'p1'
    api()
    useDatabaseStore().setProjectPath('/p')
  })

  it('opens a table as a tab, loads it, activates an existing tab instead of a second one', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    expect(s.tabs).toHaveLength(1)
    expect(s.activeTab?.kind).toBe('table')
    expect(s.selectedTable).toBe('users')
    expect(s.rows).toEqual([{ id: 1, name: 'users' }])
    await s.openTable('sites')
    expect(s.tabs).toHaveLength(2)
    expect(s.selectedTable).toBe('sites')
    await s.openTable('users')
    expect(s.tabs).toHaveLength(2)
    expect(s.selectedTable).toBe('users')
    expect(s.recent).toEqual(['users', 'sites'])
  })

  it('keeps each tab its own filters, page and edits; the façade follows the active tab', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    s.addFilter({ column: 'name', operator: '=', value: 'a' })
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await s.openTable('sites')
    expect(s.filters).toEqual([])
    expect(s.hasPendingChanges).toBe(false)
    s.activateTab(s.tabs[0].id)
    expect(s.filters).toEqual([{ column: 'name', operator: '=', value: 'a' }])
    expect(s.pendingChangeCount).toBe(1)
  })

  it('a row marked for deletion is not opened for editing', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    expect(s.isEditable).toBe(true)
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    s.startEditing('{"id":1}', 'name')
    expect(s.editingCell).toBeNull()
    s.startEditing('{"id":2}', 'name')
    expect(s.editingCell).toEqual({ rowKey: '{"id":2}', column: 'name' })
  })

  it('commits only the active tab and reloads only it', async () => {
    const a = api()
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('users')
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await s.openTable('sites')
    s.pendingDeletes.add('{"id":2}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    a.databaseGetData.mockClear()
    await s.commitChanges()
    expect(a.databaseCommitChanges).toHaveBeenCalledTimes(1)
    expect((a.databaseCommitChanges.mock.calls[0] as unknown[])[1]).toMatchObject({
      table: 'sites'
    })
    expect(a.databaseGetData).toHaveBeenCalledTimes(1)
    expect((a.databaseGetData.mock.calls[0] as unknown[])[1]).toBe('sites')
    expect(s.pendingChangeCount).toBe(0)
    s.activateTab(s.tabs[0].id)
    expect(s.pendingChangeCount).toBe(1) // users keeps its edit
  })

  it('asks before closing a dirty tab and activates the neighbour', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    await s.openTable('sites')
    s.pendingDeletes.add('{"id":2}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    confirm.answer = false
    expect(await s.closeTab(s.tabs[1].id)).toBe(false)
    expect(s.tabs).toHaveLength(2)
    confirm.answer = true
    expect(await s.closeTab(s.tabs[1].id)).toBe(true)
    expect(s.tabs).toHaveLength(1)
    expect(s.selectedTable).toBe('users')
    await s.closeTab(s.tabs[0].id)
    expect(s.activeTab).toBeNull()
  })

  it('drops the reply of a tab closed while it loaded', async () => {
    let release!: (r: unknown) => void
    api({ databaseGetData: vi.fn(() => new Promise((r) => (release = r))) })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    const opening = s.openTable('users')
    await flush()
    await s.closeTab(s.tabs[0].id)
    release(page([{ id: 1, name: 'late' }]))
    await opening.catch(() => {})
    expect(s.tabs).toHaveLength(0)
    expect(s.rows).toEqual([])
  })

  it('keeps a tab whose table fails to load, with a notice', async () => {
    api({
      databaseGetColumns: vi.fn(async () => {
        throw new Error('no such table: gone')
      })
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('gone')
    expect(s.tabs).toHaveLength(1)
    expect(s.rows).toEqual([])
    expect(
      useNoticeStore().notices.some((n) => n.scope === 'database' && /gone/.test(n.message))
    ).toBe(true)
  })

  it('a sql tab runs through the façade and reads its result as rows', async () => {
    const s = useDatabaseStore()
    s.openSql('select 7')
    expect(s.rawSqlMode).toBe(true)
    expect(s.rawSql).toBe('select 7')
    s.setRawSql('select 8')
    await s.executeRawSql()
    expect(s.rows).toEqual([{ id: 7, name: 'raw' }])
    expect(s.columns.map((c) => c.name)).toEqual(['id', 'name'])
    expect(s.selectedTable).toBeNull()
  })

  it('pins, unpins, and keeps recent to five most recent first', async () => {
    const s = useDatabaseStore()
    s.togglePin('users')
    expect(s.pinned).toEqual(['users'])
    s.togglePin('users')
    expect(s.pinned).toEqual([])
    for (const t of ['a', 'b', 'c', 'd', 'e', 'f']) await s.openTable(t)
    expect(s.recent).toEqual(['f', 'e', 'd', 'c', 'b'])
  })

  it('persists the layout debounced and restores tabs lazily on project switch', async () => {
    vi.useFakeTimers()
    try {
      const a = api({
        getDatabaseLayout: vi.fn(async () => ({
          view: 'open',
          height: 40,
          columnWidth: 260,
          pinned: ['sites'],
          recent: [],
          tabs: [
            { kind: 'table', table: 'users' },
            { kind: 'sql', sql: 'select 1' }
          ],
          activeTab: 1
        }))
      })
      const s = useDatabaseStore()
      s.setProjectPath('/p')
      await s.switchProject('p1')
      expect(s.view).toBe('open')
      expect(s.height).toBe(40)
      expect(s.pinned).toEqual(['sites'])
      expect(s.tabs).toHaveLength(2)
      expect(s.activeTab?.kind).toBe('sql')
      expect(a.databaseGetData).not.toHaveBeenCalled() // the table tab waits until activated
      s.activateTab(s.tabs[0].id)
      await vi.runAllTimersAsync()
      expect(a.databaseGetData).toHaveBeenCalledTimes(1)
      a.saveDatabaseLayout.mockClear()
      s.setHeight(55)
      s.togglePin('users')
      await vi.advanceTimersByTimeAsync(400)
      expect(a.saveDatabaseLayout).toHaveBeenCalledTimes(1)
      const saved = (a.saveDatabaseLayout.mock.calls[0] as unknown[])[1] as Record<string, unknown>
      expect(saved.height).toBe(55)
      expect(saved.pinned).toEqual(['sites', 'users'])
      expect(saved.tabs).toEqual([
        { kind: 'table', table: 'users' },
        { kind: 'sql', sql: 'select 1' }
      ])
      expect(saved.activeTab).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('collapse and expand toggle against the open view; the height stays', () => {
    const s = useDatabaseStore()
    s.openPanel()
    expect(s.view).toBe('open')
    s.setHeight(45)
    s.toggleCollapsed()
    expect(s.view).toBe('collapsed')
    s.toggleCollapsed()
    expect(s.view).toBe('open')
    s.toggleExpanded()
    expect(s.view).toBe('expanded')
    s.toggleExpanded()
    expect(s.view).toBe('open')
    expect(s.height).toBe(45)
    s.closePanel()
    expect(s.isOpen).toBe(false)
  })
})

describe('databaseStore review fixes', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    confirm.answer = true
    useProjectStore().activeProjectId = 'p1'
    api()
    useDatabaseStore().setProjectPath('/p')
  })

  it('C1: a load in flight for the old project writes nothing after the path changes', async () => {
    let release!: (r: unknown) => void
    const a = api({
      databaseGetColumns: vi.fn((path: string) =>
        path === '/a' ? new Promise((r) => (release = r)) : Promise.resolve(columns)
      )
    })
    const s = useDatabaseStore()
    s.setProjectPath('/a')
    const opening = s.openTable('users')
    await flush()
    s.setProjectPath('/b')
    release(columns)
    await opening
    await flush()
    // A's columns led to no page for A; the tab holds B's page only
    expect(a.databaseGetData).toHaveBeenCalled()
    expect(a.databaseGetData.mock.calls.every((c) => (c as unknown[])[0] === '/b')).toBe(true)
    expect(s.rows).toEqual([{ id: 1, name: 'users' }])
  })

  it('C1: the store follows the active project and its target itself, panel or no panel', async () => {
    const projects = useProjectStore()
    projects.projects = [
      { id: 'p1', name: 'A', path: '/a' },
      { id: 'p2', name: 'B', path: '/b', sshConfigs: [{ id: 'ssh1', host: 'h' }] }
    ] as never
    const session = useSessionStore()
    session.setActiveProject('p2')
    projects.activeProjectId = 'p2'
    await nextTick()
    const s = useDatabaseStore()
    expect(s.projectPath).toBe('/b')
    session.setExecutionTarget('p2', 'ssh1' as never)
    await nextTick()
    expect(s.connectionContext?.ssh).toMatchObject({ id: 'ssh1' })
  })

  it('I8: a target change discards pending edits and marks the tabs stale', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    s.setProjectPath('/p', { id: 'ssh1', host: 'h' } as never)
    expect(s.pendingChangeCount).toBe(0)
    expect(s.tableTab?.loaded).toBe(false)
  })

  it('I1: Retry after a page failure loads the page again, and a table whose columns are empty is not loaded', async () => {
    const a = api({
      databaseGetColumns: vi.fn(async () => []),
      databaseGetData: vi
        .fn()
        .mockRejectedValueOnce(new Error('no such table: gone'))
        .mockResolvedValueOnce(page([{ id: 1, name: 'back' }]))
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('gone')
    expect(s.tableTab?.loaded).toBe(false)
    const notice = useNoticeStore().notices.find((n) => n.scope === 'database')!
    expect(notice.message).toContain('gone')
    await notice.action!.run()
    await flush()
    expect(a.databaseGetData).toHaveBeenCalledTimes(2)
    expect(s.rows).toEqual([{ id: 1, name: 'back' }])
  })

  it('I2: the commit notice retries the tab that failed, not the active one', async () => {
    const a = api({
      databaseCommitChanges: vi
        .fn()
        .mockResolvedValueOnce({ success: false, errors: ['locked'] })
        .mockResolvedValueOnce({ success: true, errors: [] })
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('users')
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await s.commitChanges()
    const retry = useNoticeStore().notices.find((n) => /Commit failed/.test(n.message))!
    await s.openTable('sites')
    s.pendingDeletes.add('{"id":2}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await retry.action!.run()
    expect((a.databaseCommitChanges.mock.calls[1] as unknown[])[1]).toMatchObject({
      table: 'users'
    })
    expect(s.pendingChangeCount).toBe(1) // sites keeps its edit
  })

  it('I3: a committed change whose reload fails is reported as committed', async () => {
    api({
      databaseGetData: vi
        .fn()
        .mockResolvedValueOnce(page([{ id: 1, name: 'a' }]))
        .mockRejectedValueOnce(new Error('gone away'))
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('users')
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    await s.commitChanges()
    const messages = useNoticeStore().notices.map((n) => n.message)
    expect(messages.some((m) => /1 change committed/.test(m))).toBe(true)
    expect(messages.some((m) => /Commit failed/.test(m))).toBe(false)
    expect(s.pendingChangeCount).toBe(0)
  })

  it('I4: the same load error twice gives a notice twice', async () => {
    api({
      databaseGetData: vi
        .fn()
        .mockResolvedValueOnce(page([{ id: 1, name: 'a' }]))
        .mockRejectedValue(new Error('boom'))
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('users')
    await s.applyFilters()
    const notices = useNoticeStore()
    expect(notices.notices.filter((n) => n.id === 'database-error')).toHaveLength(1)
    notices.dismiss('database-error')
    await s.applyFilters()
    expect(notices.notices.filter((n) => n.id === 'database-error')).toHaveLength(1)
  })

  it('I5: following a key into a tab whose page is still loading issues a filtered load', async () => {
    let release!: (r: unknown) => void
    const a = api({
      databaseGetData: vi.fn((_p: string, table: string) =>
        table === 'sites' && !release
          ? new Promise((r) => (release = r))
          : Promise.resolve(page([{ id: 5, name: table }]))
      )
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    const sitesOpening = s.openTable('sites') // its page hangs
    await flush()
    await s.openTable('users')
    s.navigateToRecord('sites', 5)
    release(page([{ id: 1, name: 'unfiltered' }]))
    await sitesOpening
    await flush()
    const sitesLoads = a.databaseGetData.mock.calls.filter((c) => (c as unknown[])[1] === 'sites')
    const last = sitesLoads.at(-1) as unknown[]
    expect((last[2] as { filters?: unknown }).filters).toEqual([
      { column: 'id', operator: '=', value: '5' }
    ])
    expect(s.selectedTable).toBe('sites')
    expect(s.rows).toEqual([{ id: 5, name: 'sites' }])
  })

  it('I6: typing SQL schedules a save', async () => {
    vi.useFakeTimers()
    try {
      const a = api()
      const s = useDatabaseStore()
      s.setProjectPath('/p')
      await s.switchProject('p1')
      s.openSql('')
      await vi.advanceTimersByTimeAsync(400)
      a.saveDatabaseLayout.mockClear()
      s.setRawSql('select 1')
      await vi.advanceTimersByTimeAsync(400)
      expect(a.saveDatabaseLayout).toHaveBeenCalledTimes(1)
      expect(
        ((a.saveDatabaseLayout.mock.calls[0] as unknown[])[1] as { tabs: unknown[] }).tabs
      ).toEqual([{ kind: 'sql', sql: 'select 1' }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('I7: switching connection asks when a tab is dirty and keeps the SQL tabs', async () => {
    const s = useDatabaseStore()
    await s.openTable('users')
    s.pendingDeletes.add('{"id":1}')
    s.pendingDeletes = new Set(s.pendingDeletes)
    s.openSql('select 2')
    confirm.answer = false
    await s.switchConnection({
      name: 'other',
      driver: 'mysql',
      database: 'o',
      connection: 'other',
      isLaravelConnection: true
    })
    expect(s.tabs).toHaveLength(2)
    expect(s.selectedConnection).toBeNull()
    confirm.answer = true
    await s.switchConnection({
      name: 'other',
      driver: 'mysql',
      database: 'o',
      connection: 'other',
      isLaravelConnection: true
    })
    expect(s.tabs.map((t) => t.kind)).toEqual(['sql'])
    expect(s.selectedConnection?.name).toBe('other')
  })

  it('exports the active table with its filters and names the file; a capped export says so; a cancelled dialog is silent', async () => {
    const a = api({
      databaseExportCsv: vi
        .fn()
        .mockResolvedValueOnce({ path: '/x/deployments.csv', rows: 10000, capped: true })
        .mockResolvedValueOnce({ path: null, rows: 0, capped: false })
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    await s.openTable('users')
    s.addFilter({ column: 'id', operator: '>', value: '1' })
    await s.exportCsv()
    expect((a.databaseExportCsv.mock.calls[0] as unknown[])[1]).toEqual({
      table: 'users',
      filters: [{ column: 'id', operator: '>', value: '1' }],
      orderBy: 'id',
      orderDir: 'asc'
    })
    const notices = useNoticeStore().notices
    expect(
      notices.some((n) => /first 10,000 rows/.test(n.message) && /deployments\.csv/.test(n.message))
    ).toBe(true)
    const count = notices.length
    await s.exportCsv()
    expect(useNoticeStore().notices.length).toBe(count)
    expect(s.exporting).toBe(false)
  })

  it('C1: a SQL tab exports the rows it holds — the editor text is never run again', async () => {
    const a = api({
      databaseExportCsv: vi.fn(async () => ({ path: '/x/query.csv', rows: 1, capped: false }))
    })
    const s = useDatabaseStore()
    s.setProjectPath('/p')
    s.openSql('select 7')
    await s.executeRawSql()
    s.setRawSql('delete from users')
    await s.exportCsv()
    const request = (a.databaseExportCsv.mock.calls[0] as unknown[])[1] as Record<string, unknown>
    expect(request.sql).toBeUndefined()
    expect(request).toEqual({ columns: ['id', 'name'], rows: [{ id: 7, name: 'raw' }] })
    expect(a.databaseExecuteRaw).toHaveBeenCalledTimes(1)
  })
})

describe('databaseStore staging a write', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    confirm.answer = true
    useProjectStore().activeProjectId = 'p1'
    api({
      databaseGetData: vi.fn(async () =>
        page([
          { id: 1, name: 'a' },
          { id: 2, name: 'b' }
        ])
      )
    })
    useDatabaseStore().setProjectPath('/p')
  })

  it('opens the table, shows only the named rows, and puts the change in as pending edits over the loaded values', async () => {
    const s = useDatabaseStore()
    await flush()
    await s.stageWrite({
      table: 'users',
      kind: 'update',
      keyColumn: 'id',
      keys: [1, 2],
      set: { name: 'z' }
    })
    const tab = s.tableTab!
    expect(tab.table).toBe('users')
    expect(tab.filters).toEqual([{ column: 'id', operator: 'in', value: '1,2' }])
    expect(tab.pendingUpdates.get('{"id":1}')).toEqual({
      type: 'update',
      primaryKey: { id: 1 },
      edits: { name: { column: 'name', originalValue: 'a', newValue: 'z', isNull: false } }
    })
    expect(tab.pendingUpdates.get('{"id":2}')?.edits.name.originalValue).toBe('b')
    expect(s.isOpen).toBe(true)
  })

  it('stages a delete, one key with =, and keeps a hand edit on the same row', async () => {
    const s = useDatabaseStore()
    await flush()
    await s.openTable('users')
    await flush()
    s.tableTab!.pendingUpdates.set('{"id":1}', {
      type: 'update',
      primaryKey: { id: 1 },
      edits: { other: { column: 'other', originalValue: 'x', newValue: 'y', isNull: false } }
    })
    await s.stageWrite({
      table: 'users',
      kind: 'update',
      keyColumn: 'id',
      keys: [1],
      set: { name: null }
    })
    const tab = s.tableTab!
    expect(tab.filters).toEqual([{ column: 'id', operator: '=', value: '1' }])
    expect(Object.keys(tab.pendingUpdates.get('{"id":1}')!.edits).sort()).toEqual(['name', 'other'])
    expect(tab.pendingUpdates.get('{"id":1}')!.edits.name).toMatchObject({
      newValue: null,
      isNull: true
    })
    await s.stageWrite({ table: 'users', kind: 'delete', keyColumn: 'id', keys: [2], set: {} })
    expect([...tab.pendingDeletes]).toEqual(['{"id":2}'])
  })

  it('keys the pending edits by the loaded row, whatever the literal type, and counts what it staged', async () => {
    const s = useDatabaseStore()
    await flush()
    const staged = await s.stageWrite({
      table: 'users',
      kind: 'update',
      keyColumn: 'id',
      keys: ['1', 3],
      set: { name: 'z' }
    })
    const tab = s.tableTab!
    // '1' in the statement is row id 1 in the grid; 3 is not on the page and is not staged
    expect([...tab.pendingUpdates.keys()]).toEqual(['{"id":1}'])
    expect(tab.pendingUpdates.get('{"id":1}')!.primaryKey).toEqual({ id: 1 })
    expect(staged).toBe(1)
    expect(
      await s.stageWrite({ table: 'users', kind: 'delete', keyColumn: 'id', keys: ['2'], set: {} })
    ).toBe(1)
    expect([...tab.pendingDeletes]).toEqual(['{"id":2}'])
  })

  it('reloads every tab of a table after a commit and keeps its pending edits', async () => {
    const a = api({ databaseGetData: vi.fn(async () => page([{ id: 1, name: 'a' }])) })
    const s = useDatabaseStore()
    await flush()
    await s.openTable('users')
    await flush()
    s.tableTab!.pendingDeletes.add('{"id":9}')
    const before = a.databaseGetData.mock.calls.length
    await s.reloadTable('users')
    expect(a.databaseGetData.mock.calls.length).toBe(before + 1)
    expect(s.tableTab!.pendingDeletes.has('{"id":9}')).toBe(true)
    await s.reloadTable('sites')
    expect(a.databaseGetData.mock.calls.length).toBe(before + 1)
  })
})

describe('databaseStore docking', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    useProjectStore().activeProjectId = 'p1'
  })

  it('keeps the dock and its width in the layout, defaults old layouts to beside the code', async () => {
    vi.useFakeTimers()
    try {
      const a = api({
        getDatabaseLayout: vi.fn(async () => ({
          view: 'open',
          height: 40,
          columnWidth: 230,
          pinned: [],
          recent: [],
          tabs: [],
          activeTab: null
        }))
      })
      const s = useDatabaseStore()
      s.setProjectPath('/p')
      await s.switchProject('p1')
      expect(s.assistantDock).toBe('code')
      expect(s.assistantWidth).toBe(380)
      a.saveDatabaseLayout.mockClear()
      s.setAssistantDock('drawer')
      s.setAssistantWidth(9999)
      expect(s.assistantWidth).toBe(600)
      await vi.advanceTimersByTimeAsync(400)
      const saved = (a.saveDatabaseLayout.mock.calls.at(-1) as unknown[])[1] as Record<
        string,
        unknown
      >
      expect(saved).toMatchObject({ assistantDock: 'drawer', assistantWidth: 600 })
    } finally {
      vi.useRealTimers()
    }
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDatabaseStore } from './databaseStore'
import { useProjectStore } from './projectStore'
import { useNoticeStore } from './noticeStore'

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

import { describe, it, expect, vi } from 'vitest'
import { newTableTab } from './tabs'
import { loadTableTab, loadPage, commitTab, payloadFor } from './tableTab'

const ctx = { projectPath: '/p' }
const page = (rows: Record<string, unknown>[], total = rows.length) => ({
  columns: ['id', 'name'],
  rows,
  total,
  page: 1,
  perPage: 50,
  executionTime: 3,
  sql: 'select *'
})

function api(overrides: Record<string, unknown> = {}) {
  const a = {
    databaseGetColumns: vi.fn(async () => [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true },
      { name: 'name', type: 'varchar', nullable: true, default: null, isPrimary: false }
    ]),
    databaseGetForeignKeys: vi.fn(async () => [
      { column: 'site_id', referencedTable: 'sites', referencedColumn: 'id' }
    ]),
    databaseGetData: vi.fn(async () => page([{ id: 1, name: 'a' }])),
    databaseCommitChanges: vi.fn(async () => ({ success: true, errors: [] })),
    ...overrides
  }
  window.electronAPI = a as never
  return a
}

describe('tableTab', () => {
  it('loads columns and foreign keys once, orders by the primary key, then the page', async () => {
    const a = api()
    const tab = newTableTab('users')
    await loadTableTab(ctx, tab)
    expect(tab.loaded).toBe(true)
    expect(tab.orderBy).toBe('id')
    expect(tab.foreignKeys.get('site_id')?.referencedTable).toBe('sites')
    expect(tab.rows).toEqual([{ id: 1, name: 'a' }])
    expect(tab.totalRows).toBe(1)
    expect(tab.ms).toBe(3)
    expect(tab.loading).toBe(false)
    await loadTableTab(ctx, tab)
    expect(a.databaseGetColumns).toHaveBeenCalledTimes(1)
    expect(a.databaseGetData).toHaveBeenCalledTimes(2)
  })

  it('sends page, sort and plain filters', async () => {
    const a = api()
    const tab = newTableTab('users')
    tab.loaded = true
    tab.page = 3
    tab.perPage = 25
    tab.orderBy = 'name'
    tab.orderDir = 'desc'
    tab.filters = [{ column: 'name', operator: 'like', value: 'a%' }]
    await loadPage(ctx, tab)
    expect(a.databaseGetData).toHaveBeenCalledWith(
      '/p',
      'users',
      {
        page: 3,
        perPage: 25,
        orderBy: 'name',
        orderDir: 'desc',
        filters: [{ column: 'name', operator: 'like', value: 'a%' }]
      },
      undefined,
      undefined,
      undefined
    )
  })

  it('drops a reply that is older than the latest load', async () => {
    let release!: (r: unknown) => void
    const first = new Promise((r) => (release = r))
    const a = api({
      databaseGetData: vi
        .fn()
        .mockReturnValueOnce(first)
        .mockResolvedValueOnce(page([{ id: 2, name: 'second' }]))
    })
    const tab = newTableTab('users')
    tab.loaded = true
    const p1 = loadPage(ctx, tab)
    const p2 = loadPage(ctx, tab)
    await p2
    release(page([{ id: 1, name: 'first' }]))
    await p1
    expect(tab.rows).toEqual([{ id: 2, name: 'second' }])
    expect(a.databaseGetData).toHaveBeenCalledTimes(2)
  })

  it('keeps the tab empty and reports the message when a load fails', async () => {
    api({
      databaseGetData: vi.fn(async () => {
        throw new Error('no such table')
      })
    })
    const tab = newTableTab('gone')
    await expect(loadTableTab(ctx, tab)).rejects.toThrow('no such table')
    expect(tab.rows).toEqual([])
    expect(tab.loading).toBe(false)
  })

  it('builds the commit payload from the pending edits and commits only them', async () => {
    const a = api()
    const tab = newTableTab('users')
    tab.loaded = true
    tab.columns = [{ name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }]
    tab.pendingUpdates.set('{"id":1}', {
      type: 'update',
      primaryKey: { id: 1 },
      edits: { name: { column: 'name', originalValue: 'a', newValue: 'b', isNull: false } }
    })
    tab.pendingDeletes.add('{"id":2}')
    tab.pendingInserts.set('t', { type: 'insert', tempId: 't', values: { name: 'c' } })
    expect(payloadFor(tab)).toEqual({
      table: 'users',
      inserts: [{ values: { name: 'c' } }],
      updates: [{ primaryKey: { id: 1 }, changes: { name: 'b' } }],
      deletes: [{ primaryKey: { id: 2 } }]
    })
    const result = await commitTab(ctx, tab)
    expect(result).toEqual({ ok: true, count: 3 })
    expect(a.databaseCommitChanges).toHaveBeenCalledTimes(1)
    expect(tab.pendingUpdates.size).toBe(0)
    expect(tab.pendingDeletes.size).toBe(0)
    expect(tab.pendingInserts.size).toBe(0)
    expect(a.databaseGetData).toHaveBeenCalledTimes(1) // reloaded after the commit
  })

  it('leaves the edits in place when the commit is refused', async () => {
    api({
      databaseCommitChanges: vi.fn(async () => ({ success: false, errors: ['no primary key'] }))
    })
    const tab = newTableTab('users')
    tab.loaded = true
    tab.pendingDeletes.add('{"id":2}')
    expect(await commitTab(ctx, tab)).toEqual({ ok: false, message: 'no primary key' })
    expect(tab.pendingDeletes.size).toBe(1)
  })
})

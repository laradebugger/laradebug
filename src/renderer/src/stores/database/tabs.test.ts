import { describe, it, expect } from 'vitest'
import {
  newTableTab,
  newSqlTab,
  newActivityTab,
  tabTitle,
  isDirty,
  editCount,
  sqlColumns
} from './tabs'

describe('database tabs', () => {
  it('makes a table tab with empty state and a unique id', () => {
    const a = newTableTab('users')
    const b = newTableTab('users')
    expect(a.kind).toBe('table')
    expect(a.table).toBe('users')
    expect(a.id).not.toBe(b.id)
    expect(a.page).toBe(1)
    expect(a.perPage).toBe(50)
    expect(a.orderDir).toBe('asc')
    expect(a.rows).toEqual([])
    expect(a.pendingUpdates.size).toBe(0)
    expect(a.loaded).toBe(false)
  })

  it('titles a table tab by its table and a sql tab by its first line, cut at 24', () => {
    expect(tabTitle(newTableTab('deployments'))).toBe('deployments')
    expect(tabTitle(newSqlTab(''))).toBe('SQL')
    expect(tabTitle(newSqlTab('  \n select 1'))).toBe('select 1')
    expect(tabTitle(newSqlTab('select s.name, count(*) as failed from deployments'))).toBe(
      'select s.name, count(*) …'
    )
  })

  it('counts a table tab as dirty from any pending update, insert or delete', () => {
    const t = newTableTab('users')
    expect(isDirty(t)).toBe(false)
    t.pendingDeletes.add('{"id":1}')
    expect(isDirty(t)).toBe(true)
    expect(editCount(t)).toBe(1)
    t.pendingInserts.set('tmp', { type: 'insert', tempId: 'tmp', values: {} })
    expect(editCount(t)).toBe(2)
    expect(isDirty(newSqlTab('select 1'))).toBe(false)
  })

  it('turns a result into unknown-typed columns', () => {
    expect(
      sqlColumns({
        columns: ['a', 'b'],
        rows: [],
        total: 0,
        page: 1,
        perPage: 0,
        executionTime: 1,
        sql: ''
      })
    ).toEqual([
      { name: 'a', type: 'unknown', nullable: true, default: null, isPrimary: false },
      { name: 'b', type: 'unknown', nullable: true, default: null, isPrimary: false }
    ])
  })

  it('makes an activity tab, idle, titled Activity, never dirty', () => {
    const t = newActivityTab()
    expect(t.kind).toBe('activity')
    expect(t.status).toBe('idle')
    expect(t.range).toBe(1)
    expect(t.unit).toBe('hours')
    expect(t.entries).toEqual([])
    expect(tabTitle(t)).toBe('Activity')
    expect(isDirty(t)).toBe(false)
  })
})

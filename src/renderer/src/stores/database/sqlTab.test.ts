import { describe, it, expect, vi } from 'vitest'
import { newSqlTab } from './tabs'
import { runSql, statementKind } from './sqlTab'

const ctx = { projectPath: '/p' }
const result = (rows: Record<string, unknown>[]) => ({
  columns: ['n'],
  rows,
  total: rows.length,
  page: 1,
  perPage: 0,
  executionTime: 7,
  sql: 'select 1 as n'
})

describe('sqlTab', () => {
  it('runs the query, keeps the result and the time, clears an explain', async () => {
    const run = vi.fn(async () => result([{ n: 1 }]))
    window.electronAPI = { databaseExecuteRaw: run } as never
    const tab = newSqlTab('select 1 as n')
    tab.explain = result([])
    await runSql(ctx, tab)
    expect(run).toHaveBeenCalledWith('/p', 'select 1 as n', undefined, undefined, undefined)
    expect(tab.result?.rows).toEqual([{ n: 1 }])
    expect(tab.ms).toBe(7)
    expect(tab.explain).toBeNull()
    expect(tab.running).toBe(false)
  })

  it('does nothing for a blank query and keeps the last result when a run fails', async () => {
    const run = vi.fn(async () => {
      throw new Error('syntax error')
    })
    window.electronAPI = { databaseExecuteRaw: run } as never
    const blank = newSqlTab('   ')
    await runSql(ctx, blank)
    expect(run).not.toHaveBeenCalled()
    const tab = newSqlTab('selec 1')
    tab.result = result([{ n: 9 }])
    await expect(runSql(ctx, tab)).rejects.toThrow('syntax error')
    expect(tab.result?.rows).toEqual([{ n: 9 }])
    expect(tab.running).toBe(false)
  })

  it('classifies a statement by its first keyword', () => {
    expect(statementKind('  SELECT 1')).toBe('read')
    expect(statementKind('with x as (select 1) select * from x')).toBe('read')
    expect(statementKind('explain select 1')).toBe('read')
    expect(statementKind('update users set a = 1')).toBe('write')
    expect(statementKind('-- note\ndelete from users')).toBe('write')
    expect(statementKind('')).toBe('empty')
  })
})

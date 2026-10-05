import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { newSqlTab } from './tabs'
import { useNoticeStore } from '../noticeStore'
import { runSql, explainSql, statementKind, proposeSql } from './sqlTab'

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
  beforeEach(() => setActivePinia(createPinia()))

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

  it('explains into the tab beside its result, which stays', async () => {
    const explain = vi.fn(async () => result([{ n: 'SCAN users' }]))
    window.electronAPI = { databaseExplain: explain } as never
    const tab = newSqlTab('select 1 as n')
    tab.result = result([{ n: 1 }])
    await explainSql(ctx, tab)
    expect(explain).toHaveBeenCalledWith('/p', 'select 1 as n', undefined, undefined, undefined)
    expect(tab.explain?.rows).toEqual([{ n: 'SCAN users' }])
    expect(tab.result?.rows).toEqual([{ n: 1 }])
    expect(tab.running).toBe(false)
  })
  it('asks the data: the proposal goes in front of the tab history, ten at most, a stale answer is dropped', async () => {
    const replies: Array<{ explanation: string; sql: string | null }> = []
    let release!: (r: unknown) => void
    const aiProposeSql = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
      .mockImplementation(async (req: { ask: string }) => {
        const reply = { explanation: `re: ${req.ask}`, sql: `select '${req.ask}'` }
        replies.push(reply)
        return reply
      })
    window.electronAPI = { aiProposeSql } as never
    const tab = newSqlTab('select 1')
    tab.proposals = Array.from({ length: 10 }, (_, i) => ({
      ask: `old ${i}`,
      explanation: '',
      sql: null,
      at: ''
    }))
    const slow = proposeSql(ctx, tab, 'first', [], 'sqlite')
    expect(tab.asking).toBe(true)
    await proposeSql(ctx, tab, 'second', [], 'sqlite')
    release({ explanation: 'late', sql: 'select 0' })
    await slow
    expect(tab.asking).toBe(false)
    expect(tab.proposals).toHaveLength(10)
    expect(tab.proposals[0]).toMatchObject({
      ask: 'second',
      explanation: 're: second',
      sql: "select 'second'"
    })
    expect(tab.proposals.some((p) => p.explanation === 'late')).toBe(false)
    expect(tab.shown).toBe(0)
    // the request carries the tab's earlier asks and the dialect
    const req = aiProposeSql.mock.calls[1][0] as { earlier: unknown[]; driver: string; sql: string }
    expect(req.driver).toBe('sqlite')
    expect(req.sql).toBe('select 1')
    expect(req.earlier).toHaveLength(10)
  })

  it('reports a failed ask and leaves the tab as it was', async () => {
    window.electronAPI = { aiProposeSql: vi.fn(async () => ({ error: 'no key' })) } as never
    const tab = newSqlTab('select 1')
    await proposeSql(ctx, tab, 'x', [], 'sqlite')
    expect(tab.proposals).toEqual([])
    expect(tab.asking).toBe(false)
    expect(useNoticeStore().notices.some((n) => /no key/.test(n.message))).toBe(true)
  })
})

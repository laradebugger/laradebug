import { describe, it, expect } from 'vitest'
import type { DebuggerEvent, SQLQuery } from '@shared/types'
import { queryFromDump, mergeQueries, logFromDump } from './dumpCaptures'

const ev = (type: string, content: unknown, extra: Partial<DebuggerEvent> = {}): DebuggerEvent => ({
  id: 'x',
  timestamp: '2026-10-09T10:00:00.000Z',
  type,
  content,
  ...extra
})

describe('queries sent through ray() and ds()', () => {
  it("ray's executed_query (bindings already in the SQL) and LaraDumps' queries become query rows", () => {
    expect(
      queryFromDump(
        ev(
          'executed_query',
          { sql: 'select * from users where id = 1', connection_name: 'mysql', time: 0.7 },
          { source: 'ray' }
        )
      )
    ).toEqual({
      query: 'select * from users where id = 1',
      bindings: [],
      time: 0.7,
      connection: 'mysql',
      source: 'ray'
    })
    expect(
      queryFromDump(
        ev(
          'queries',
          {
            time: 0.4,
            connectionName: 'sqlite',
            query: { sql: 'select ?', bindings: [1], time: 0.4, connectionName: 'sqlite' }
          },
          { source: 'laradumps' }
        )
      )
    ).toEqual({
      query: 'select ?',
      bindings: [1],
      time: 0.4,
      connection: 'sqlite',
      source: 'laradumps'
    })
    expect(queryFromDump(ev('log', 'x'))).toBeNull()
  })

  it('a query the run already captured is not listed twice; one run more often than captured is', () => {
    const run: SQLQuery[] = [
      { query: 'select * from users where id = ?', bindings: [1], time: 1 },
      { query: 'select 1', bindings: [], time: 1 }
    ]
    const external: SQLQuery[] = [
      { query: 'select *  from users\n where id = 1', bindings: [], time: 1, source: 'ray' },
      { query: 'select ?', bindings: [1], time: 1, source: 'laradumps' },
      { query: 'select ?', bindings: [1], time: 1, source: 'laradumps' },
      { query: 'select 2', bindings: [], time: 1, source: 'ray' }
    ]
    expect(mergeQueries(run, external).map((q) => [q.query, q.source ?? 'run'])).toEqual([
      ['select * from users where id = ?', 'run'],
      ['select 1', 'run'],
      ['select ?', 'laradumps'],
      ['select 2', 'ray']
    ])
  })
})

describe('logs sent through ray() and ds()', () => {
  it("ray's application_log is an info log, its context read from the dump", () => {
    expect(
      logFromDump(
        ev(
          'application_log',
          { value: 'Synced', context: 'array:1 [\n  "user" => 1\n]' },
          { source: 'ray' }
        )
      )
    ).toMatchObject({ level: 'info', message: 'Synced', context: { user: 1 }, reporter: 'ray' })
  })

  it("LaraDumps' log keeps its level; its context comes from original_content", () => {
    expect(
      logFromDump(
        ev(
          'log_application',
          {
            message: 'Card declined',
            level: 'warning',
            context: 'x',
            original_content: "[\n    'invoice' => 1042,\n]"
          },
          { source: 'laradumps' }
        )
      )
    ).toMatchObject({
      level: 'warning',
      message: 'Card declined',
      context: { invoice: 1042 },
      reporter: 'laradumps'
    })
    expect(logFromDump(ev('log_application', { message: 'x', level: 'shout' }))?.level).toBe('info')
    expect(logFromDump(ev('dump', 'x'))).toBeNull()
  })
})

import { describe, it, expect } from 'vitest'
import type { ExecutionResult, RunHistoryEntry } from '@shared/types'
import { summaryOf, summaryLine, groupByDay, timeLabel } from './history'

function run(partial: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    runId: 'r1',
    source: { kind: 'user' },
    status: 'ok',
    resultMode: 'all',
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    exitCode: 0,
    executionTime: 142.4,
    output: '',
    ...partial
  }
}
const entry = (timestamp: string, extra: Partial<RunHistoryEntry> = {}): RunHistoryEntry => ({
  id: timestamp,
  runId: 'r',
  source: { kind: 'user' },
  code: '1;',
  output: '',
  outputFormat: 'plain',
  timestamp,
  ...extra
})

describe('summaryOf', () => {
  it('counts results, queries, requests and warnings and rounds the time', () => {
    const s = summaryOf(
      run({
        blocks: [
          { kind: 'expression', index: 1, label: '1', line: 1, text: '1' },
          { kind: 'warning', level: 'Warning', message: 'x', line: 2, file: null },
          { kind: 'output', text: 'hi' }
        ],
        sqlQueries: [{ query: 'select 1', bindings: [], time: 1 }],
        httpRequests: []
      })
    )
    expect(s).toEqual({ status: 'ok', results: 1, queries: 1, requests: 0, warnings: 1, ms: 142 })
  })

  it('keeps the first line of the error for a failed run', () => {
    const s = summaryOf(
      run({
        status: 'error',
        exception: {
          class: 'RuntimeException',
          message: 'no build step\nmore',
          file: 'f',
          line: 1,
          trace: []
        } as never
      })
    )
    expect(s.status).toBe('error')
    expect(s.line).toBe('RuntimeException · no build step')
    expect(
      summaryOf(
        run({
          status: 'error',
          exception: {
            class: 'App\\Exceptions\\Gone',
            message: '',
            file: '',
            line: 1,
            trace: []
          } as never
        })
      ).line
    ).toBe('Gone')
    expect(summaryOf(run({ status: 'error', stderr: 'PHP Fatal error: boom\nx' })).line).toBe(
      'PHP Fatal error: boom'
    )
  })
})

describe('summaryLine', () => {
  it('omits zero counts, always says the time, singular where one', () => {
    expect(
      summaryLine({ status: 'ok', results: 1, queries: 2, requests: 0, warnings: 0, ms: 18 })
    ).toBe('1 result · 2 queries · 18 ms')
    expect(
      summaryLine({ status: 'ok', results: 0, queries: 0, requests: 1, warnings: 1, ms: 4 })
    ).toBe('1 request · 1 warning · 4 ms')
  })
})

describe('groupByDay and timeLabel', () => {
  const now = new Date('2026-10-04T14:00:00')
  it('groups into Today, Yesterday and dated days, newest first', () => {
    const groups = groupByDay(
      [entry('2026-10-04T13:58:00'), entry('2026-10-03T18:40:00'), entry('2026-09-29T11:00:00')],
      now
    )
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Yesterday', 'Tue 29 Sep'])
    expect(groups[0].entries).toHaveLength(1)
  })
  it('says minutes for today under an hour, else the clock time', () => {
    expect(timeLabel('2026-10-04T13:59:40', now)).toBe('now')
    expect(timeLabel('2026-10-04T13:58:00', now)).toBe('2 min')
    expect(timeLabel('2026-10-04T12:10:00', now)).toBe('12:10')
    expect(timeLabel('2026-10-03T18:40:00', now)).toBe('18:40')
  })
})

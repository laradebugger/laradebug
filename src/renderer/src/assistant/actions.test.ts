import { describe, it, expect } from 'vitest'
import { slashActions } from './actions'
import { toChip } from './context'
import type { AIAttachment, AttachmentChip } from '@shared/types'

const code: AIAttachment = { kind: 'code', text: '1;', lines: 1, hash: 'h' }
const focused: AIAttachment = {
  kind: 'result',
  runId: 'r',
  index: 2,
  block: { kind: 'expression', index: 2, label: 'x', line: 2, text: '' },
  chips: { queries: 2, queryMs: 1, requests: 0, requestMs: 0, warnings: 0 },
  queries: [],
  requests: []
}
const runWithWarning: AIAttachment = {
  kind: 'runs',
  runs: [
    {
      runId: 'r',
      full: true,
      line: 'ok',
      result: {
        runId: 'r',
        source: { kind: 'user' },
        status: 'ok',
        resultMode: 'all',
        blocks: [
          { kind: 'warning', level: 'Warning', message: 'Undefined array key', line: 5, file: null }
        ],
        exception: null,
        parseError: null,
        notices: [],
        sqlQueries: [
          { query: 'select 1', bindings: [], time: 9 },
          { query: 'select 2', bindings: [], time: 1 }
        ],
        httpRequests: [],
        stderr: '',
        exitCode: 0,
        executionTime: 1,
        output: ''
      }
    }
  ]
}

describe('slashActions', () => {
  it('describes explain, fix and sql from the chips', () => {
    const byId = Object.fromEntries(
      slashActions([toChip(focused), toChip(runWithWarning)]).map((a) => [a.id, a])
    )
    expect(byId.explain.description).toBe('What #2 returned and why it ran 2 queries')
    expect(byId.fix.description).toBe('Fix the warning on line 5 and run again')
    expect(byId.sql.description).toBe('Explain query 1 (EXPLAIN plan)')
    expect(byId.sql.prompt).toContain('EXPLAIN')
    expect(byId.clear.prompt).toBeNull()
  })

  it('falls back when nothing is focused and drops /sql without a query', () => {
    const ids = slashActions([toChip(code)]).map((a) => a.id)
    expect(ids).toEqual(['explain', 'fix', 'test', 'clear'])
    expect(slashActions([toChip(code)])[0].description).toBe('What this code does')
  })
  it('describes /fix from a focused exception chip', () => {
    const chips: AttachmentChip[] = [
      {
        id: 'exception:r',
        automatic: false,
        sticky: false,
        label: 'Exception · QueryException',
        attachment: {
          kind: 'exception',
          runId: 'r',
          exception: { class: 'Illuminate\\Database\\QueryException', message: 'x', frames: [] }
        }
      }
    ]
    const fix = slashActions(chips).find((a) => a.id === 'fix')!
    expect(fix.description).toBe('Fix the QueryException and run again')
  })
  it('describes /explain from a selection chip', () => {
    const chips: AttachmentChip[] = [
      toChip({ kind: 'code', text: '$a', lines: 3, hash: 'h' }, true),
      toChip({ kind: 'selection', text: '$b = 2;', from: 2, to: 3 }, true)
    ]
    const explain = slashActions(chips).find((a) => a.id === 'explain')!
    expect(explain.description).toBe('What lines 2–3 do')
  })
})

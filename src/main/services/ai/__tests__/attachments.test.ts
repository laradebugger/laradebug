import { describe, it, expect } from 'vitest'
import { formatAttachments, renderUserMessage } from '../attachments'
import { createMockExecutionResult } from '../../__tests__/testUtils'

const result = createMockExecutionResult({
  runId: 'run_1',
  status: 'ok',
  executionTime: 112,
  blocks: [
    {
      kind: 'expression',
      index: 2,
      label: 'User::all()',
      line: 2,
      text: 'Collection {#1}',
      value: {
        t: 'collection',
        class: 'Illuminate\\Database\\Eloquent\\Collection',
        id: 1,
        items: [{ k: 0, v: { t: 'int', v: 1 } }],
        count: 1,
        model: null
      }
    }
  ],
  sqlQueries: [
    { query: 'select * from users', bindings: [1], time: 5.46, origin: { line: 2, block: 2 } }
  ]
})

describe('formatAttachments', () => {
  it('is empty with nothing attached', () => {
    expect(formatAttachments([])).toBe('')
  })

  it('renders code, a full run, a one-line run, a focused result and a bounded file', () => {
    const text = formatAttachments([
      { kind: 'code', text: '$a = 1;', lines: 1, hash: 'h' },
      {
        kind: 'runs',
        runs: [
          { runId: 'run_0', full: false, line: 'error · boom' },
          { runId: 'run_1', full: true, line: 'ok · 1 result · 1 query', result }
        ]
      },
      {
        kind: 'result',
        runId: 'run_1',
        index: 2,
        block: result.blocks[0],
        chips: { queries: 1, queryMs: 5.46, requests: 0, requestMs: 0, warnings: 0 },
        queries: result.sqlQueries,
        requests: []
      },
      {
        kind: 'file',
        path: 'app/Models/User.php',
        content: '<?php\nclass User {}',
        lines: 2,
        totalLines: 900
      }
    ])
    expect(text.startsWith('<context>\n')).toBe(true)
    expect(text.trimEnd().endsWith('</context>')).toBe(true)
    expect(text).toContain('## Code (1 line)\n```php\n$a = 1;\n```')
    expect(text).toContain('## Run run_0 (user · error) — boom')
    expect(text).toContain('## Run run_1 (user · ok · 112 ms) — full')
    expect(text).toContain('## Result #2 — `User::all()` → Collection (1)')
    expect(text).toContain('1. 5.46 ms  select * from users (bindings: [1])')
    expect(text).toContain('## File app/Models/User.php (2 of 900 lines)')
  })

  it('renders a query with its origin, a request, a warning, a log, a dump and earlier runs', () => {
    const text = formatAttachments([
      { kind: 'query', runId: 'run_1', index: 0, query: result.sqlQueries[0] },
      {
        kind: 'request',
        request: {
          id: 'r',
          timestamp: 't',
          method: 'GET',
          url: 'https://x/y',
          requestHeaders: {},
          requestBody: null,
          statusCode: 200,
          responseHeaders: { 'content-type': 'application/json' },
          responseBody: '{"ok":true}',
          duration: 53,
          error: null
        }
      },
      {
        kind: 'warning',
        runId: 'run_1',
        block: {
          kind: 'warning',
          level: 'Warning',
          message: 'Undefined array key "x"',
          line: 5,
          file: null
        }
      },
      {
        kind: 'log',
        entry: { id: 'l', timestamp: '14:02', level: 'warning', message: 'slow', raw: '' }
      },
      { kind: 'dump', event: { id: 'd', type: 'log', timestamp: 't', content: 'hello' } as never },
      {
        kind: 'earlierRuns',
        runs: [
          {
            code: 'User::all();',
            status: 'ok',
            summary: 'Collection …',
            at: '2026-10-04T10:00:00Z'
          }
        ]
      }
    ])
    expect(text).toContain(
      '## Query 1 (5.46 ms, from result #2, line 2)\n```sql\nselect * from users\n```\nbindings: [1]'
    )
    expect(text).toContain('## Request GET https://x/y → 200 (53 ms)')
    expect(text).toContain('{"ok":true}')
    expect(text).toContain('## Warning on line 5\nUndefined array key "x"')
    expect(text).toContain('## Log [WARNING 14:02] slow')
    expect(text).toContain('## Dump (log)\nhello')
    expect(text).toContain('## Earlier runs\n- ok · `User::all();` → Collection …')
  })

  it('puts the block before the question, or the prompt when the message has one', () => {
    const m = {
      id: 'u',
      role: 'user' as const,
      content: 'why?',
      timestamp: 't',
      attachments: [{ kind: 'code' as const, text: '1;', lines: 1, hash: 'h' }]
    }
    expect(renderUserMessage(m)).toMatch(/^<context>[\s\S]*<\/context>\n\nwhy\?$/)
    expect(renderUserMessage({ ...m, attachments: [], prompt: 'Explain it' })).toBe('Explain it')
  })
})

import { describe, it, expect } from 'vitest'
import type { ExecutionResult, RunHistoryEntry } from '@shared/types'
import {
  tableAttachment,
  exceptionAttachment,
  contextDelta,
  hashCode,
  chipLabel,
  fileAttachment,
  resultAttachment,
  earlierRunsAttachment,
  chipId,
  toChip,
  runsAttachment
} from './context'

function run(id: string, partial: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    runId: id,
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
    executionTime: 10,
    output: '',
    ...partial
  }
}
const seenNothing = { codeHash: null, runIds: [] as string[] }

describe('contextDelta', () => {
  it('attaches the code on the first message and only when it changed afterwards', () => {
    const first = contextDelta(seenNothing, { code: '$a = 1;\n$b = 2;', runs: [] }, 'latest')
    expect(first.map((c) => c.label)).toEqual(['Code · 2 lines'])
    expect(first[0].automatic).toBe(true)
    const seen = { codeHash: hashCode('$a = 1;\n$b = 2;'), runIds: [] }
    expect(contextDelta(seen, { code: '$a = 1;\n$b = 2;', runs: [] }, 'latest')).toEqual([])
    expect(contextDelta(seen, { code: '$a = 1;\n$b = 3;', runs: [] }, 'latest')[0].label).toBe(
      'Code · changed · 2 lines'
    )
  })

  it('attaches the editor selection as its own chip, after the code, whatever the model has seen', () => {
    const seen = { codeHash: hashCode('$a = 1;\n$b = 2;\n$c = 3;'), runIds: [] }
    const chips = contextDelta(
      seen,
      {
        code: '$a = 1;\n$b = 2;\n$c = 3;',
        runs: [],
        selection: { text: '$b = 2;\n$c = 3;', from: 2, to: 3 }
      },
      'latest'
    )
    expect(chips.map((c) => c.label)).toEqual(['Selection · lines 2–3'])
    expect(chips[0]).toMatchObject({ id: 'selection', automatic: true, sticky: false })
    expect(chips[0].attachment).toEqual({
      kind: 'selection',
      text: '$b = 2;\n$c = 3;',
      from: 2,
      to: 3
    })
    const one = contextDelta(
      seenNothing,
      { code: '$a = 1;', runs: [], selection: { text: '$a', from: 1, to: 1 } },
      'latest'
    )
    expect(one.map((c) => c.label)).toEqual(['Code · 1 line', 'Selection · line 1'])
    // a blank selection is no selection
    expect(
      contextDelta(
        seen,
        {
          code: '$a = 1;\n$b = 2;\n$c = 3;',
          runs: [],
          selection: { text: '  \n', from: 1, to: 2 }
        },
        'latest'
      )
    ).toEqual([])
  })

  it('attaches the tables in play as automatic chips after the code and the selection', () => {
    const sites = {
      table: 'sites',
      columns: [{ name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }],
      foreignKeys: [],
      rowCount: 31,
      timestamps: []
    }
    const servers = { ...sites, table: 'servers', rowCount: null }
    const chips = contextDelta(
      seenNothing,
      { code: '$a = 1;', runs: [], schema: [sites, servers] },
      'latest'
    )
    expect(chips.map((c) => c.label)).toEqual(['Code · 1 line', 'sites · 31 rows', 'servers'])
    expect(chips[1]).toMatchObject({ id: 'table:sites', automatic: true, sticky: false })
    expect(chips[1].attachment).toMatchObject({ kind: 'table', table: 'sites', rowCount: 31 })
    // from the + menu the same table is a sticky chip
    const sticky = toChip(tableAttachment(sites))
    expect(sticky).toMatchObject({ id: 'table:sites', sticky: true, automatic: false })
    expect(chipId(sticky.attachment)).toBe('table:sites')
    expect(contextDelta(seenNothing, { code: '', runs: [], schema: [] }, 'latest')).toEqual([])
  })

  it('ignores blank code and trailing whitespace', () => {
    expect(contextDelta(seenNothing, { code: '  \n', runs: [] }, 'latest')).toEqual([])
    const seen = { codeHash: hashCode('$a = 1;'), runIds: [] }
    expect(contextDelta(seen, { code: '$a = 1;  \n\n', runs: [] }, 'latest')).toEqual([])
  })

  it('attaches the runs since the last message as one chip', () => {
    const runs = [
      run('r1'),
      run('r2', { blocks: [{ kind: 'expression', index: 1, label: '1', line: 1, text: '1' }] }),
      run('r3', { sqlQueries: [{ query: 'select 1', bindings: [], time: 1 }] })
    ]
    const chips = contextDelta(
      { codeHash: hashCode('x'), runIds: ['r1'] },
      { code: 'x', runs },
      'latest'
    )
    expect(chips.map((c) => c.label)).toEqual(['Runs · 2 since last message'])
    expect(chips[0].attachment.kind).toBe('runs')
    expect(chips[0].id).toBe('runs')
  })

  it('labels a single new run by what it holds', () => {
    const r = run('r1', {
      blocks: [{ kind: 'expression', index: 1, label: '1', line: 1, text: '1' }],
      sqlQueries: [{ query: 'select 1', bindings: [], time: 1 }]
    })
    const [chip] = contextDelta(seenNothing, { code: '', runs: [r] }, 'latest')
    expect(chip.label).toBe('Run · 1 result · 1 query')
  })

  it('honours the runs choice: all, latest, none', () => {
    const runs = [run('r1'), run('r2')]
    const all = contextDelta(seenNothing, { code: '', runs }, 'all')[0]
    expect((all.attachment as { runs: { full: boolean }[] }).runs.map((r) => r.full)).toEqual([
      true,
      true
    ])
    const latest = contextDelta(seenNothing, { code: '', runs }, 'latest')[0]
    expect((latest.attachment as { runs: { full: boolean }[] }).runs.map((r) => r.full)).toEqual([
      false,
      true
    ])
    expect(contextDelta(seenNothing, { code: '', runs }, 'none')).toEqual([])
  })

  it('lists a failed run as one line with its error', () => {
    const failed = run('r1', {
      status: 'error',
      stderr: 'PHP Fatal error: boom\nmore',
      exitCode: 255
    })
    const [chip] = contextDelta(seenNothing, { code: '', runs: [failed, run('r2')] }, 'latest')
    const older = (chip.attachment as { runs: { full: boolean; line: string }[] }).runs[0]
    expect(older.full).toBe(false)
    expect(older.line).toBe('error · PHP Fatal error: boom')
  })
})

describe('attachments', () => {
  it('bounds a file at 400 lines and says so', () => {
    const a = fileAttachment(
      'app/Models/User.php',
      Array.from({ length: 1212 }, (_, i) => `line ${i + 1}`).join('\n')
    )
    expect(a.kind).toBe('file')
    if (a.kind !== 'file') return
    expect(a.lines).toBe(400)
    expect(a.totalLines).toBe(1212)
    expect(a.content.split('\n')).toHaveLength(400)
    expect(chipLabel(a)).toBe('app/Models/User.php · 400 of 1,212 lines')
    expect(chipId(a)).toBe('file:app/Models/User.php')
  })

  it('focuses a result with its queries, requests and chips', () => {
    const r = run('r1', {
      blocks: [
        {
          kind: 'expression',
          index: 2,
          label: 'User::all()',
          line: 2,
          text: '[]',
          value: { t: 'collection', class: 'C', id: 1, items: [], count: 3, model: null }
        }
      ],
      sqlQueries: [
        { query: 'select 1', bindings: [], time: 2, origin: { line: 2, block: 2 } },
        { query: 'select 2', bindings: [], time: 1, origin: { line: 9, block: null } }
      ]
    })
    const a = resultAttachment(r, 2)
    expect(a.kind).toBe('result')
    if (a.kind !== 'result') return
    expect(a.queries).toHaveLength(1)
    expect(a.chips.queries).toBe(1)
    expect(chipLabel(a)).toBe('#2 result · 1 query')
    expect(chipId(a)).toBe('result:r1:2')
  })

  it('builds earlier runs from history, skipping runs already in the delta', () => {
    const a = earlierRunsAttachment(
      [
        {
          id: 'h1',
          runId: 'r9',
          source: { kind: 'user' },
          code: 'User::all();',
          output: 'Collection …',
          outputFormat: 'php-dump',
          timestamp: '2026-10-04T10:00:00Z'
        },
        {
          id: 'h2',
          runId: 'r1',
          source: { kind: 'user' },
          code: '1;',
          output: '1',
          outputFormat: 'plain',
          timestamp: '2026-10-04T09:00:00Z'
        }
      ],
      ['r1']
    )
    expect(a.kind).toBe('earlierRuns')
    if (a.kind !== 'earlierRuns') return
    expect(a.runs).toHaveLength(1)
    expect(a.runs[0]).toMatchObject({ code: 'User::all();', status: 'ok', summary: 'Collection …' })
    expect(chipLabel(a)).toBe('Earlier runs · 1')
  })

  it('reads the status and the line from the summary when the entry has one, and keeps 20 at most', () => {
    const entry = (i: number, extra: Partial<RunHistoryEntry> = {}): RunHistoryEntry => ({
      id: `h${i}`,
      runId: `r${i}`,
      source: { kind: 'user' },
      code: `${i};`,
      output: '#1 fine\nmore',
      outputFormat: 'plain',
      timestamp: '2026-10-04T10:00:00Z',
      ...extra
    })
    const failed = entry(0, {
      output: '#1 fine',
      summary: {
        status: 'error',
        results: 1,
        queries: 0,
        requests: 0,
        warnings: 0,
        ms: 9,
        line: 'TypeError · x is not a function'
      }
    })
    const ok = entry(1, {
      summary: { status: 'ok', results: 2, queries: 1, requests: 0, warnings: 0, ms: 18 }
    })
    const a = earlierRunsAttachment(
      [failed, ok, ...Array.from({ length: 40 }, (_, i) => entry(i + 2))],
      []
    )
    expect(a.kind).toBe('earlierRuns')
    if (a.kind !== 'earlierRuns') return
    expect(a.runs[0]).toMatchObject({ status: 'error', summary: 'TypeError · x is not a function' })
    expect(a.runs[1]).toMatchObject({ status: 'ok', summary: '2 results · 1 query · 18 ms' })
    expect(a.runs).toHaveLength(20)
    expect(chipLabel(a)).toBe('Earlier runs · 20')
  })
})

describe('runLine', () => {
  it('uses only the first line of an exception message', () => {
    const r = run('r1', {
      status: 'error',
      exception: {
        class: 'RuntimeException',
        message: 'first line\nsecond line',
        file: 'f',
        line: 1,
        trace: []
      } as never
    })
    const [chip] = contextDelta(seenNothing, { code: '', runs: [r, run('r2')] }, 'latest')
    expect((chip.attachment as { runs: { line: string }[] }).runs[0].line).toBe(
      'error · first line'
    )
  })
  it('focuses the exception of a run with its class, message and user frames', () => {
    const result = run('run_x', {
      status: 'error',
      exception: {
        class: 'Illuminate\\Database\\QueryException',
        message: 'no such table: posts (Connection: sqlite, SQL: select * from posts)',
        line: 2,
        frames: [
          { file: 'eval()', line: 2, isVendor: false, isUser: true },
          { file: 'vendor/laravel/framework/x.php', line: 9, isVendor: true }
        ]
      }
    })
    const a = exceptionAttachment(result)
    expect(a).toMatchObject({ kind: 'exception', runId: result.runId })
    expect(chipId(a)).toBe(`exception:${result.runId}`)
    expect(chipLabel(a)).toBe('Exception · QueryException')
    expect(toChip(a).sticky).toBe(false)
  })
})

describe('the migrations note', () => {
  it('is an automatic chip that counts the lines', () => {
    const a = { kind: 'migrations' as const, lines: ['x migrated', 'y rolled back'] }
    expect(toChip(a, true)).toMatchObject({
      id: 'migrations',
      label: 'Migrations · 2',
      automatic: true
    })
  })

  it('a failed run with nothing to say reads as its status alone, no dangling dot', () => {
    const a = runsAttachment(
      [
        run('t', { status: 'timeout', stderr: '' }),
        run('c', { status: 'cancelled' }),
        run('e', { status: 'error', stderr: 'PHP Fatal: x\nmore' })
      ],
      'none'
    ) as unknown as { runs: Array<{ line: string }> }
    expect(a.runs.map((r) => r.line)).toEqual(['timeout', 'cancelled', 'error · PHP Fatal: x'])
  })
})

describe('chips for files, images and PDFs from disk', () => {
  const text = {
    kind: 'diskFile' as const,
    name: 'deploy.log',
    content: 'x',
    lines: 12,
    totalLines: 12,
    language: 'text'
  }
  const image = {
    kind: 'image' as const,
    name: 'shot.png',
    mediaType: 'image/png' as const,
    bytes: 348_160
  }
  const pdf = { kind: 'pdf' as const, name: 'spec.pdf', bytes: 2_097_152, pages: 12 }
  it('labels: lines, size, pages (or size when the pages are unknown)', () => {
    expect(chipLabel(text)).toBe('deploy.log · 12 lines')
    expect(chipLabel(image)).toBe('shot.png · 340 KB')
    expect(chipLabel(pdf)).toBe('spec.pdf · 12 pages')
    expect(chipLabel({ ...pdf, pages: null })).toBe('spec.pdf · 2.0 MB')
  })
  it('one chip for the same file attached twice; not sticky: it goes with the next message', () => {
    expect(chipId(image)).toBe(chipId({ ...image, data: 'AAAA' }))
    expect(chipId(text)).not.toBe(chipId({ ...text, name: 'other.log' }))
    expect(toChip(image).sticky).toBe(false)
    expect(toChip(text).sticky).toBe(false)
  })

  it('two different files with the same name and size are two chips; the same file is one', () => {
    const log = (hash: string) => ({
      kind: 'diskFile' as const,
      name: 'laravel.log',
      content: 'x',
      lines: 3,
      totalLines: 3,
      language: 'text',
      hash
    })
    expect(chipId(log('aaaaaaaaaaaa'))).not.toBe(chipId(log('bbbbbbbbbbbb')))
    expect(chipId(log('aaaaaaaaaaaa'))).toBe(chipId(log('aaaaaaaaaaaa')))
  })
})

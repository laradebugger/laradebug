import { describe, it, expect } from 'vitest'
import type { ExecutionResult } from '@shared/types'
import type { ToolActivityRow, RunRecord } from '../stores/aiStore'
import { classify, groupSummary, rowView } from './toolGroup'

function row(over: Partial<ToolActivityRow>): ToolActivityRow {
  return {
    toolCallId: over.toolCallId ?? 'x',
    toolName: 'Read',
    status: 'completed',
    outcome: 'ok',
    at: 0,
    doneAt: 100,
    ...over
  }
}

const result: ExecutionResult = {
  status: 'ok',
  resultMode: 'all',
  exception: null,
  parseError: null,
  notices: [],
  stderr: '',
  runId: 'run_1',
  source: { kind: 'assistant', code: 'User::count();', model: 'm' },
  exitCode: 0,
  executionTime: 112,
  output: '',
  httpRequests: [],
  blocks: [{ kind: 'expression', index: 1, label: 'User::count()', line: 1, text: '3' }],
  sqlQueries: [{ query: 'select count(*)', bindings: [], time: 0.9, origin: { line: 1, block: 1 } }]
}
const runs: RunRecord[] = [{ runId: 'run_1', code: 'User::count();', result }]
const ctx = { projectRoot: '/proj', runs, ledgerRunId: 'run_1' }

describe('classify', () => {
  it('sorts tools into read, edit, run and other', () => {
    for (const t of [
      'Read',
      'Glob',
      'Grep',
      'read_file',
      'list_directory',
      'find_file',
      'WebFetch'
    ])
      expect(classify(t)).toBe('read')
    for (const t of ['Edit', 'MultiEdit', 'Write', 'NotebookEdit']) expect(classify(t)).toBe('edit')
    for (const t of ['execute_tinker', 'mcp__laradebug__execute_tinker', 'Bash'])
      expect(classify(t)).toBe('run')
    expect(classify('Task')).toBe('other')
  })
})

describe('groupSummary', () => {
  it('counts the calls by class and outcome and times the group', () => {
    const rows = [
      row({ toolCallId: 'a', toolName: 'Read', at: 0, doneAt: 1000 }),
      row({ toolCallId: 'b', toolName: 'Grep', at: 1000, doneAt: 2000 }),
      row({ toolCallId: 'c', toolName: 'Edit', at: 2000, doneAt: 5000 }),
      row({ toolCallId: 'd', toolName: 'mcp__laradebug__execute_tinker', at: 5000, doneAt: 9000 }),
      row({ toolCallId: 'e', toolName: 'Bash', outcome: 'denied', at: 9000, doneAt: 12000 })
    ]
    expect(groupSummary(rows)).toBe('5 tool calls · read 2, edited 1, ran 2, 1 denied · 12 s')
  })

  it('ticks a group that is still running from the clock, and reads well with one call', () => {
    const rows = [
      row({ toolName: 'Read', status: 'calling', outcome: undefined, at: 0, doneAt: undefined })
    ]
    expect(groupSummary(rows, 2000)).toBe('1 tool call · read 1 · 2.0 s')
    expect(groupSummary([])).toBe('')
  })

  it('names blocked and failed calls too', () => {
    const rows = [
      row({ toolCallId: 'a', toolName: 'Read', outcome: 'blocked', at: 0, doneAt: 500 }),
      row({
        toolCallId: 'b',
        toolName: 'Grep',
        status: 'error',
        outcome: 'error',
        at: 0,
        doneAt: 900
      })
    ]
    expect(groupSummary(rows)).toBe('2 tool calls · read 2, 1 blocked, 1 failed · 0.9 s')
  })
})

describe('rowView', () => {
  it('shows a read relative to the project, and a search with its summary', () => {
    expect(
      rowView(row({ toolName: 'Read', input: { file_path: '/proj/app/Models/Server.php' } }), ctx)
    ).toEqual({
      cls: 'read',
      label: 'Read app/Models/Server.php',
      detail: '',
      state: 'ok',
      open: null
    })
    expect(
      rowView(
        row({ toolName: 'Grep', input: { pattern: 'hasManyThrough' }, summary: '3 matches' }),
        ctx
      )
    ).toMatchObject({
      label: 'Grep "hasManyThrough"',
      detail: '3 matches'
    })
  })

  it('shows an edit with its line counts and a way to open the file', () => {
    const v = rowView(
      row({
        toolName: 'Edit',
        input: {
          file_path: '/proj/app/Models/Server.php',
          old_string: 'a\nb',
          new_string: 'a\nc\nd'
        }
      }),
      ctx
    )
    expect(v).toMatchObject({
      cls: 'edit',
      label: 'Edit app/Models/Server.php',
      detail: '+2 −1',
      open: { kind: 'file', path: '/proj/app/Models/Server.php' }
    })
    expect(
      rowView(row({ toolName: 'Write', input: { file_path: 'x.php', content: 'a\nb\nc' } }), ctx)
    ).toMatchObject({
      detail: '+3',
      open: { kind: 'file', path: '/proj/x.php' }
    })
    const multi = rowView(
      row({
        toolName: 'MultiEdit',
        input: {
          file_path: '/proj/a.php',
          edits: [
            { old_string: 'a', new_string: 'b' },
            { old_string: 'c', new_string: 'c\nd' }
          ]
        }
      }),
      ctx
    )
    expect(multi.detail).toBe('+2 −1')
  })

  it('shows a Tinker run from its record, following into the ledger only while it is the shown run', () => {
    const v = rowView(
      row({ toolName: 'mcp__laradebug__execute_tinker', input: { code: 'User::count();' } }),
      ctx
    )
    expect(v).toMatchObject({
      cls: 'run',
      label: 'Ran in Tinker',
      detail: '1 result · 1 query · 0.9 ms',
      open: { kind: 'block', index: 1 }
    })
    expect(
      rowView(row({ toolName: 'execute_tinker', input: { code: 'User::count();' } }), {
        ...ctx,
        ledgerRunId: 'other'
      }).open
    ).toBeNull()
    expect(
      rowView(
        row({
          toolName: 'execute_tinker',
          input: { code: 'Other::x()' },
          summary: 'Status: ok (3 ms)'
        }),
        ctx
      )
    ).toMatchObject({
      detail: 'Status: ok (3 ms)',
      open: null
    })
  })

  it('says what happened to a denied, blocked, failed or running call', () => {
    expect(
      rowView(
        row({ toolName: 'Bash', input: { command: 'php artisan migrate' }, outcome: 'denied' }),
        ctx
      )
    ).toMatchObject({
      label: 'Bash php artisan migrate',
      detail: 'denied by you',
      state: 'denied'
    })
    expect(
      rowView(
        row({ toolName: 'Read', input: { file_path: '/proj/.env' }, outcome: 'blocked' }),
        ctx
      )
    ).toMatchObject({
      label: 'Read .env',
      detail: 'blocked by Laradebug',
      state: 'blocked'
    })
    expect(
      rowView(
        row({
          toolName: 'Grep',
          input: { pattern: 'x' },
          status: 'error',
          outcome: 'error',
          summary: 'boom'
        }),
        ctx
      )
    ).toMatchObject({
      detail: 'failed: boom',
      state: 'error'
    })
    expect(
      rowView(
        row({
          toolName: 'Read',
          input: { file_path: 'a.php' },
          status: 'calling',
          outcome: undefined,
          doneAt: undefined
        }),
        ctx
      ).state
    ).toBe('calling')
  })
  it('offers Open only for an edit that happened, inside the project', () => {
    const edit = (over: Partial<ToolActivityRow>) =>
      rowView(
        row({
          toolName: 'Edit',
          input: { file_path: '/proj/a.php', old_string: 'a', new_string: 'b' },
          ...over
        }),
        ctx
      )
    expect(edit({}).open).toEqual({ kind: 'file', path: '/proj/a.php' })
    expect(edit({ outcome: 'denied' }).open).toBeNull()
    expect(edit({ outcome: 'blocked' }).open).toBeNull()
    expect(edit({ status: 'error', outcome: 'error' }).open).toBeNull()
    expect(edit({ status: 'calling', outcome: undefined, doneAt: undefined }).open).toBeNull()
    expect(
      rowView(row({ toolName: 'Write', input: { file_path: '/etc/hosts', content: 'x' } }), ctx)
        .open
    ).toBeNull()
    expect(
      rowView(row({ toolName: 'Write', input: { file_path: '../x.php', content: 'x' } }), ctx).open
    ).toBeNull()
  })
  it('shows the database reads by what they touched', () => {
    expect(
      rowView(
        row({
          toolName: 'database_describe',
          input: { table: 'sites' },
          summary: '8 columns · 31 rows'
        }),
        ctx
      )
    ).toMatchObject({
      cls: 'read',
      label: 'Described sites',
      detail: '8 columns · 31 rows'
    })
    expect(
      rowView(
        row({
          toolName: 'database_query',
          input: { sql: 'select count(*) from deployments d join sites s on 1=1' },
          summary: '12 rows · 4 ms'
        }),
        ctx
      )
    ).toMatchObject({ cls: 'read', label: 'Queried deployments', detail: '12 rows · 4 ms' })
    expect(
      rowView(
        row({
          toolName: 'mcp__laradebug__database_query',
          input: { sql: 'select 1' },
          summary: '1 row · 1 ms'
        }),
        ctx
      ).label
    ).toBe('Queried the database')
    expect(classify('mcp__laradebug__database_describe')).toBe('read')
  })
  it('shows a database write by what it did', () => {
    const w = (over: Partial<ToolActivityRow>) =>
      rowView(
        row({
          toolName: 'mcp__laradebug__database_write',
          input: { sql: 'update deployments set a = 1 where id = 1' },
          ...over
        }),
        ctx
      )
    expect(w({ summary: 'changed 7 rows (12 ms)' })).toMatchObject({
      cls: 'edit',
      label: 'Update deployments',
      detail: '7 rows',
      state: 'ok',
      open: null
    })
    expect(w({ outcome: 'staged' })).toMatchObject({
      detail: 'staged in the grid',
      state: 'staged'
    })
    expect(w({ outcome: 'denied' }).detail).toBe('denied by you')
    expect(
      rowView(
        row({
          toolName: 'database_write',
          input: { sql: 'delete from t where id = 1' },
          summary: 'deleted 1 row (2 ms)'
        }),
        ctx
      )
    ).toMatchObject({ label: 'Delete t', detail: '1 row' })
    expect(
      groupSummary([row({ toolName: 'database_write', outcome: 'staged', at: 0, doneAt: 1000 })])
    ).toBe('1 tool call · edited 1, 1 staged · 1.0 s')
  })
})

describe('a migration row', () => {
  it('is named after the migration and counts as an edit', () => {
    expect(classify('mcp__laradebug__propose_migration')).toBe('edit')
    const view = rowView(
      row({
        toolName: 'mcp__laradebug__propose_migration',
        input: { name: 'add_x', description: 'Add x' },
        summary: 'migrated'
      }),
      { projectRoot: '/proj', runs: [], ledgerRunId: null }
    )
    expect(view.label).toBe('Migration add_x')
    expect(view.detail).toBe('migrated')
    expect(view.open).toBeNull()
  })

  it('a stopped call says so, apart from a denied one', () => {
    const rows = [
      row({
        toolCallId: 's',
        toolName: 'mcp__laradebug__execute_tinker',
        outcome: 'cancelled',
        at: 1000,
        doneAt: 2000
      })
    ]
    expect(groupSummary(rows, 2000)).toContain('1 stopped')
    expect(groupSummary(rows, 2000)).not.toContain('denied')
    expect(rowView(rows[0], { projectRoot: '', runs: [], ledgerRunId: null }).detail).toBe(
      'stopped by you'
    )
  })
})

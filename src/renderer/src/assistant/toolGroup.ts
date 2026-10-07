import type { ExecutionResult } from '@shared/types'
import type { ToolActivityRow, RunRecord } from '../stores/aiStore'
import { diffLines, diffStats } from '../utils/diff'
import { formatMs } from '../utils/ledger'
import { normalizeCode } from './answer'
import { tablesIn } from '@shared/sql'

/**
 * The folded record under an answer: one summary line, one row per tool call. Pure, so the
 * component only lays out what these return.
 */
export type ToolClass = 'read' | 'edit' | 'run' | 'other'

const READ = new Set([
  'Read',
  'Glob',
  'Grep',
  'read_file',
  'list_directory',
  'find_file',
  'WebFetch',
  'WebSearch'
])
const EDIT = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

export function classify(toolName: string): ToolClass {
  if (READ.has(toolName)) return 'read'
  if (toolName.endsWith('database_describe') || toolName.endsWith('database_query')) return 'read'
  if (toolName.endsWith('database_write')) return 'edit'
  if (toolName.endsWith('propose_migration')) return 'edit'
  if (EDIT.has(toolName)) return 'edit'
  if (toolName === 'Bash' || toolName.endsWith('execute_tinker')) return 'run'
  return 'other'
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`
const seconds = (ms: number): string =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms / 1000)} s`

/** `5 tool calls · read 2, edited 1, ran 2, 1 denied · 12 s`; '' without rows */
export function groupSummary(rows: ToolActivityRow[], now = Date.now()): string {
  if (rows.length === 0) return ''
  const by: Record<ToolClass, number> = { read: 0, edit: 0, run: 0, other: 0 }
  let denied = 0
  let staged = 0
  let blocked = 0
  let failed = 0
  let stopped = 0
  for (const r of rows) {
    by[classify(r.toolName)]++
    if (r.outcome === 'staged') staged++
    else if (r.outcome === 'denied') denied++
    else if (r.outcome === 'cancelled') stopped++
    else if (r.outcome === 'blocked') blocked++
    else if (r.outcome === 'error' || (r.status === 'error' && !r.outcome)) failed++
  }
  const parts: string[] = []
  if (by.read) parts.push(`read ${by.read}`)
  if (by.edit) parts.push(`edited ${by.edit}`)
  if (by.run) parts.push(`ran ${by.run}`)
  if (by.other) parts.push(`other ${by.other}`)
  if (staged) parts.push(`${staged} staged`)
  if (denied) parts.push(`${denied} denied`)
  if (stopped) parts.push(`${stopped} stopped`)
  if (blocked) parts.push(`${blocked} blocked`)
  if (failed) parts.push(`${failed} failed`)
  const start = Math.min(...rows.map((r) => r.at))
  const end = rows.some((r) => r.status === 'calling')
    ? now
    : Math.max(...rows.map((r) => r.doneAt ?? r.at))
  return `${plural(rows.length, 'tool call')} · ${parts.join(', ')} · ${seconds(end - start)}`
}

export interface RowView {
  cls: ToolClass
  label: string
  detail: string
  state: 'calling' | 'ok' | 'denied' | 'cancelled' | 'blocked' | 'error' | 'staged'
  open: { kind: 'file'; path: string } | { kind: 'block'; index: number } | null
}

const str = (input: Record<string, unknown> | undefined, key: string): string =>
  typeof input?.[key] === 'string' ? (input[key] as string) : ''

function relative(path: string, root: string): string {
  return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
}
function absolute(path: string, root: string): string {
  return path.startsWith('/') || !root ? path : `${root}/${path}`
}

/** `1 result · 1 query · 0.9 ms` — what a run did, for the group row and the answer's Ran line */
export function describeRun(result: ExecutionResult): string {
  if (result.exception) return `failed: ${result.exception.class.split('\\').pop()}`
  if (result.parseError) return 'failed: parse error'
  if (result.status !== 'ok') return `failed: ${result.status}`
  const results = result.blocks.filter((b) => b.kind === 'expression').length
  const parts = [results ? plural(results, 'result') : 'no results']
  if (result.sqlQueries.length) {
    parts.push(plural(result.sqlQueries.length, 'query').replace('querys', 'queries'))
    parts.push(formatMs(result.sqlQueries.reduce((sum, q) => sum + q.time, 0)))
  } else {
    parts.push(formatMs(result.executionTime))
  }
  if (result.httpRequests.length) parts.push(plural(result.httpRequests.length, 'request'))
  return parts.join(' · ')
}

function editStats(toolName: string, input: Record<string, unknown> | undefined): string {
  if (toolName === 'Write') {
    const content = str(input, 'content')
    return `+${content ? content.replace(/\n$/, '').split('\n').length : 0}`
  }
  const asText = (v: unknown): string => (typeof v === 'string' ? v : '')
  const edits =
    toolName === 'MultiEdit' && Array.isArray(input?.edits)
      ? (input!.edits as unknown[]).map((e) => {
          const edit = e && typeof e === 'object' ? (e as Record<string, unknown>) : {}
          return { old_string: asText(edit.old_string), new_string: asText(edit.new_string) }
        })
      : [{ old_string: str(input, 'old_string'), new_string: str(input, 'new_string') }]
  let added = 0
  let removed = 0
  for (const e of edits) {
    const s = diffStats(diffLines(e.old_string, e.new_string))
    added += s.added
    removed += s.removed
  }
  return `+${added} −${removed}`
}

export function rowView(
  row: ToolActivityRow,
  ctx: { projectRoot: string; runs: RunRecord[]; ledgerRunId: string | null }
): RowView {
  const cls = classify(row.toolName)
  const input = row.input
  const state: RowView['state'] =
    row.status === 'calling'
      ? 'calling'
      : (row.outcome ?? (row.status === 'error' ? 'error' : 'ok'))
  const file = str(input, 'file_path') || str(input, 'notebook_path') || str(input, 'path')
  let label = row.toolName
  let detail = row.summary ?? ''
  let open: RowView['open'] = null

  if (row.toolName.endsWith('propose_migration')) {
    label = `Migration ${str(input, 'name')}`.trimEnd()
    detail = row.summary ?? ''
  } else if (row.toolName.endsWith('database_write')) {
    const sql = str(input, 'sql')
    const verb = (/^\s*(update|delete|insert)/i.exec(sql)?.[1] ?? 'write').toLowerCase()
    label = `${verb[0].toUpperCase()}${verb.slice(1)} ${tablesIn(sql)[0] ?? 'rows'}`
    const n = /(\d+) rows?/.exec(row.summary ?? '')
    detail = n ? `${n[1]} row${n[1] === '1' ? '' : 's'}` : (row.summary ?? '')
  } else if (row.toolName.endsWith('database_describe')) {
    label = `Described ${str(input, 'table')}`.trimEnd()
  } else if (row.toolName.endsWith('database_query')) {
    const first = tablesIn(str(input, 'sql'))[0]
    label = first ? `Queried ${first}` : 'Queried the database'
  } else if (row.toolName.endsWith('execute_tinker')) {
    label = 'Ran in Tinker'
    const code = normalizeCode(str(input, 'code'))
    const run = ctx.runs.find((r) => normalizeCode(r.code) === code)
    if (run) {
      detail = describeRun(run.result)
      const first = run.result.blocks.find((b) => b.kind === 'expression')
      if (first && first.kind === 'expression' && run.result.runId === ctx.ledgerRunId) {
        open = { kind: 'block', index: first.index }
      }
    }
  } else if (cls === 'edit') {
    label = `${row.toolName} ${relative(file, ctx.projectRoot)}`
    detail = editStats(row.toolName, input)
    // Open only what was written, and only inside the project
    const path = file ? absolute(file, ctx.projectRoot) : ''
    const inside =
      !!ctx.projectRoot && path.startsWith(`${ctx.projectRoot}/`) && !path.includes('..')
    if (state === 'ok' && inside) open = { kind: 'file', path }
  } else if (row.toolName === 'Bash') {
    label = `Bash ${str(input, 'command').slice(0, 60)}`.trimEnd()
    detail = ''
  } else if (row.toolName === 'Grep' || row.toolName === 'Glob') {
    label = `${row.toolName} "${str(input, 'pattern')}"`
  } else if (row.toolName === 'find_file') {
    label = `find_file "${str(input, 'filename')}"`
  } else if (row.toolName === 'WebFetch' || row.toolName === 'WebSearch') {
    label = `${row.toolName} ${str(input, 'url') || str(input, 'query')}`
  } else if (file) {
    label = `${row.toolName} ${relative(file, ctx.projectRoot)}`
    detail = row.toolName === 'Read' || row.toolName === 'list_directory' ? '' : detail
  }

  if (state === 'staged') detail = 'staged in the grid'
  else if (state === 'denied') detail = 'denied by you'
  else if (state === 'cancelled') detail = 'stopped by you'
  else if (state === 'blocked') detail = 'blocked by Laradebug'
  else if (state === 'error') detail = `failed: ${row.summary ?? ''}`.trimEnd()
  return { cls, label, detail, state, open }
}

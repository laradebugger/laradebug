import type {
  AIAttachment,
  AttachmentChip,
  DebuggerEvent,
  ExecutionResult,
  HttpRequest,
  PailLogEntry,
  RunBlock,
  RunHistoryEntry,
  TableDescription
} from '@shared/types'
import { chipsFor } from '../utils/ledger'
import { toJson } from '../utils/valueTree'
import { summaryLine } from '../utils/history'

/**
 * What the composer attaches: the chips, their labels, and the delta — the code and
 * runs the model has not seen yet. Pure; the stores feed it and read its chips.
 */
export interface Seen {
  codeHash: string | null
  runIds: string[]
}
export type RunsChoice = 'all' | 'latest' | 'none'

const FILE_LINES = 400
const VALUE_BYTES = 4096
const DUMP_BYTES = 2048

/** djb2 over the trimmed code: cheap, stable, no dependency */
export function hashCode(code: string): string {
  let h = 5381
  const s = code.trimEnd()
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(16)
}

const count = (n: number) => n.toLocaleString('en-US')
const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
const plural = (n: number, w: string) => `${count(n)} ${w}${n === 1 ? '' : 's'}`
const queries = (n: number) => (n === 1 ? '1 query' : `${n} queries`)
const lineCount = (s: string) => (s.trim() ? s.trimEnd().split('\n').length : 0)
const results = (r: ExecutionResult) => r.blocks.filter((b) => b.kind === 'expression').length

/** One line for a run that is not sent in full */
function runLine(r: ExecutionResult): string {
  if (r.status !== 'ok') {
    const err = (
      (r.exception?.message ?? r.parseError?.message ?? r.stderr).split('\n')[0] ?? ''
    ).trim()
    return err ? `${r.status} · ${err}` : r.status
  }
  return `ok · ${plural(results(r), 'result')} · ${queries(r.sqlQueries.length)}`
}

export function codeAttachment(code: string): AIAttachment {
  return { kind: 'code', text: code.trimEnd(), lines: lineCount(code), hash: hashCode(code) }
}

/** The runs since the last message, newest last; which are full follows the choice */
export function runsAttachment(runs: ExecutionResult[], choice: RunsChoice): AIAttachment {
  return {
    kind: 'runs',
    runs: runs.map((r, i) => {
      const full = choice === 'all' || (choice === 'latest' && i === runs.length - 1)
      return { runId: r.runId, full, line: runLine(r), ...(full ? { result: r } : {}) }
    })
  }
}

export function resultAttachment(result: ExecutionResult, index: number): AIAttachment {
  const block = result.blocks.find((b) => b.kind === 'expression' && b.index === index)!
  return {
    kind: 'result',
    runId: result.runId,
    index,
    block,
    chips: chipsFor(result, index),
    queries: result.sqlQueries.filter((q) => q.origin?.block === index),
    requests: result.httpRequests.filter((r) => r.origin?.block === index)
  }
}

export function queryAttachment(result: ExecutionResult, index: number): AIAttachment {
  return { kind: 'query', runId: result.runId, index, query: result.sqlQueries[index] }
}

export function requestAttachment(request: HttpRequest): AIAttachment {
  return { kind: 'request', request }
}

export function warningAttachment(result: ExecutionResult, block: RunBlock): AIAttachment {
  return { kind: 'warning', runId: result.runId, block }
}

export function selectionAttachment(sel: { text: string; from: number; to: number }): AIAttachment {
  return { kind: 'selection', text: sel.text.replace(/\s+$/, ''), from: sel.from, to: sel.to }
}

const TABLE_COLUMNS = 60
export function tableAttachment(d: TableDescription): AIAttachment {
  return {
    kind: 'table',
    table: d.table,
    columns: d.columns.slice(0, TABLE_COLUMNS),
    foreignKeys: d.foreignKeys,
    rowCount: d.rowCount
  }
}

export function exceptionAttachment(result: ExecutionResult): AIAttachment {
  return { kind: 'exception', runId: result.runId, exception: result.exception! }
}

export function fileAttachment(path: string, content: string): AIAttachment {
  const all = content.split('\n')
  const kept = all.slice(0, FILE_LINES)
  return {
    kind: 'file',
    path,
    content: kept.join('\n'),
    lines: kept.length,
    totalLines: all.length
  }
}

export function logAttachment(entry: PailLogEntry): AIAttachment {
  return { kind: 'log', entry }
}

export function dumpAttachment(event: DebuggerEvent): AIAttachment {
  const content =
    typeof event.content === 'string' ? event.content : JSON.stringify(event.content ?? null)
  return { kind: 'dump', event: { ...event, content: content.slice(0, DUMP_BYTES) } }
}

const EARLIER_RUNS = 20

/**
 * History entries as one line each, the newest 20; runs the delta already carries are left out.
 * An entry's summary says what it came to; entries saved before summaries existed are read from
 * the first line of their output.
 */
export function earlierRunsAttachment(
  entries: RunHistoryEntry[],
  excludeRunIds: string[]
): AIAttachment {
  const skip = new Set(excludeRunIds)
  return {
    kind: 'earlierRuns',
    runs: entries
      .filter((e) => !skip.has(e.runId))
      .slice(0, EARLIER_RUNS)
      .map((e) => ({
        code: e.code,
        status: e.summary
          ? e.summary.status
          : /^(Parse error|PHP exited|Run failed|[A-Z][A-Za-z\\]+Exception)/.test(e.output)
            ? 'error'
            : 'ok',
        summary: e.summary
          ? e.summary.status === 'error'
            ? (e.summary.line ?? 'failed')
            : summaryLine(e.summary)
          : (e.output.split('\n')[0] ?? '').slice(0, 120),
        at: e.timestamp
      }))
  }
}

/** A focused value as JSON, cut at 4 KB; the dump text when there is no tree */
export function boundedJson(block: RunBlock): string {
  if (block.kind !== 'expression') return ''
  const text = block.value ? JSON.stringify(toJson(block.value), null, 2) : block.text
  return text.length > VALUE_BYTES ? `${text.slice(0, VALUE_BYTES)}\n… cut at 4 KB` : text
}

export function chipId(a: AIAttachment): string {
  switch (a.kind) {
    case 'code':
      return 'code'
    case 'runs':
      return 'runs'
    case 'result':
      return `result:${a.runId}:${a.index}`
    case 'query':
      return `query:${a.runId}:${a.index}`
    case 'request':
      return `request:${a.request.id}`
    case 'warning':
      return `warning:${a.runId}:${a.block.kind === 'warning' ? a.block.line : 0}`
    case 'exception':
      return `exception:${a.runId}`
    case 'selection':
      return 'selection'
    case 'table':
      return `table:${a.table}`
    case 'file':
      return `file:${a.path}`
    // the same file picked and then dropped is one chip
    case 'diskFile':
      return a.hash ? `diskFile:${a.hash}` : `diskFile:${a.name}:${a.totalLines}`
    case 'image':
      return a.hash ? `image:${a.hash}` : `image:${a.name}:${a.bytes}`
    case 'pdf':
      return a.hash ? `pdf:${a.hash}` : `pdf:${a.name}:${a.bytes}`
    case 'log':
      return `log:${a.entry.id}`
    case 'dump':
      return `dump:${a.event.id}`
    case 'earlierRuns':
      return 'earlierRuns'
    case 'migrations':
      return 'migrations'
  }
}

export function chipLabel(a: AIAttachment): string {
  switch (a.kind) {
    case 'code':
      return `Code · ${plural(a.lines, 'line')}`
    case 'runs': {
      if (a.runs.length === 1) {
        const r = a.runs[0].result
        if (!r) return 'Run · 1'
        const parts = [`Run · ${plural(results(r), 'result')}`]
        if (r.sqlQueries.length) parts.push(queries(r.sqlQueries.length))
        if (r.httpRequests.length) parts.push(plural(r.httpRequests.length, 'request'))
        return parts.join(' · ')
      }
      return `Runs · ${a.runs.length} since last message`
    }
    case 'result': {
      const parts = [`#${a.index} result`]
      if (a.chips.queries) parts.push(queries(a.chips.queries))
      if (a.chips.requests) parts.push(plural(a.chips.requests, 'request'))
      return parts.join(' · ')
    }
    case 'query':
      return `query ${a.index + 1}`
    case 'request':
      return `${a.request.method} ${a.request.url.replace(/^https?:\/\//, '').slice(0, 40)}`
    case 'warning':
      return a.block.kind === 'warning' ? `Warning · line ${a.block.line ?? '?'}` : 'Warning'
    case 'exception':
      return `Exception · ${a.exception.class.split('\\').pop()}`
    case 'selection':
      return a.from === a.to ? `Selection · line ${a.from}` : `Selection · lines ${a.from}–${a.to}`
    case 'table':
      return a.rowCount === null ? a.table : `${a.table} · ${plural(a.rowCount, 'row')}`
    case 'diskFile':
      return `${a.name} · ${plural(a.lines, 'line')}`
    case 'image':
      return `${a.name} · ${size(a.bytes)}`
    case 'pdf':
      return a.pages ? `${a.name} · ${plural(a.pages, 'page')}` : `${a.name} · ${size(a.bytes)}`
    case 'file':
      return a.lines < a.totalLines
        ? `${a.path} · ${count(a.lines)} of ${count(a.totalLines)} lines`
        : `${a.path} · ${plural(a.lines, 'line')}`
    case 'log':
      return `${a.entry.level.toUpperCase()} · ${a.entry.message.slice(0, 40)}`
    case 'dump':
      return `Dump · ${(a.event.label || a.event.type || '').slice(0, 40)}`
    case 'earlierRuns':
      return `Earlier runs · ${a.runs.length}`
    case 'migrations':
      return `Migrations · ${a.lines.length}`
  }
}

const STICKY: AIAttachment['kind'][] = ['file', 'request', 'log', 'dump', 'table']

export function toChip(a: AIAttachment, automatic = false): AttachmentChip {
  return {
    id: chipId(a),
    attachment: a,
    label: chipLabel(a),
    automatic,
    sticky: STICKY.includes(a.kind)
  }
}

/** The automatic chips: what the model has not seen yet */
export function contextDelta(
  seen: Seen,
  current: {
    code: string
    runs: ExecutionResult[]
    selection?: { text: string; from: number; to: number } | null
    schema?: TableDescription[] // the open table and its FK targets while the drawer is open
  },
  choice: RunsChoice
): AttachmentChip[] {
  const chips: AttachmentChip[] = []
  const code = current.code
  if (code.trim()) {
    const hash = hashCode(code)
    if (hash !== seen.codeHash) {
      const chip = toChip(codeAttachment(code), true)
      if (seen.codeHash !== null) chip.label = `Code · changed · ${plural(lineCount(code), 'line')}`
      chips.push(chip)
    }
  }
  // The selection is a pointer into the code, cheap and always current: it goes every time
  if (current.selection?.text.trim())
    chips.push(toChip(selectionAttachment(current.selection), true))
  // The tables in play follow the drawer: automatic, and dismissable like the code chip
  for (const d of current.schema ?? [])
    chips.push({ ...toChip(tableAttachment(d), true), sticky: false })
  const seenRuns = new Set(seen.runIds)
  const fresh = current.runs.filter((r) => !seenRuns.has(r.runId))
  if (fresh.length && choice !== 'none') chips.push(toChip(runsAttachment(fresh, choice), true))
  return chips
}

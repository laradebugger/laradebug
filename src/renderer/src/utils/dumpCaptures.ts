import type { DebuggerEvent, PailLogEntry, SQLQuery } from '@shared/types'
import { inlineBindings } from './sqlBindings'
import { parseVarExport } from './varExport'
import { parseSfDump } from './sfDump'
import { toJson } from './valueTree'

// Queries and logs that arrive through ray() / ds() belong in the Queries and Logs panels, not
// among the dumps (ray()->showQueries(), ds()->queriesOn(), their log forwarding)

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const source = (e: DebuggerEvent) => e.source ?? 'ray'

/** ray's executed_query (bindings already in the SQL) or LaraDumps' queries, as a query row */
export function queryFromDump(e: DebuggerEvent): SQLQuery | null {
  const c = e.content
  if (!isObj(c)) return null
  if (e.type === 'executed_query' && typeof c.sql === 'string') {
    return {
      query: c.sql,
      bindings: Array.isArray(c.bindings) ? c.bindings : [],
      time: num(c.time),
      connection: typeof c.connection_name === 'string' ? c.connection_name : undefined,
      source: source(e)
    }
  }
  if (e.type === 'queries' && isObj(c.query) && typeof c.query.sql === 'string') {
    const q = c.query
    return {
      query: q.sql as string,
      bindings: Array.isArray(q.bindings) ? q.bindings : [],
      time: num(q.time ?? c.time),
      connection:
        typeof (q.connectionName ?? c.connectionName) === 'string'
          ? ((q.connectionName ?? c.connectionName) as string)
          : undefined,
      source: source(e)
    }
  }
  return null
}

/** The SQL as it ran, whitespace folded: what two reports of one query have in common */
const key = (q: SQLQuery) => inlineBindings(q.query, q.bindings).replace(/\s+/g, ' ').trim()

/**
 * The run's own queries, then those ray() / ds() reported that the run did not already capture.
 * Counted, not just matched: a query run twice and captured once is listed twice.
 */
export function mergeQueries(run: SQLQuery[], external: SQLQuery[]): SQLQuery[] {
  const captured = new Map<string, number>()
  for (const q of run) captured.set(key(q), (captured.get(key(q)) ?? 0) + 1)
  const extra = external.filter((q) => {
    const left = captured.get(key(q)) ?? 0
    if (left === 0) return true
    captured.set(key(q), left - 1)
    return false
  })
  return extra.length ? [...run, ...extra] : run
}

const LEVELS = ['debug', 'info', 'notice', 'warning', 'error', 'critical', 'alert', 'emergency']

/** A log context as data: LaraDumps' var_export, or the Symfony dump ray sends */
function contextOf(c: Record<string, unknown>): Record<string, unknown> | undefined {
  const fromExport =
    typeof c.original_content === 'string' ? parseVarExport(c.original_content) : undefined
  if (isObj(fromExport)) return fromExport
  if (typeof c.context === 'string') {
    const node = parseSfDump(c.context)
    const data = node ? toJson(node) : undefined
    if (isObj(data)) return data
  }
  return isObj(c.context) ? c.context : undefined
}

/** ray's application_log or LaraDumps' log_application, as a log row */
export function logFromDump(e: DebuggerEvent): PailLogEntry | null {
  const c = e.content
  if (!isObj(c)) return null
  const message =
    e.type === 'application_log' ? c.value : e.type === 'log_application' ? c.message : undefined
  if (typeof message !== 'string') return null
  const level = (
    typeof c.level === 'string' && LEVELS.includes(c.level) ? c.level : 'info'
  ) as PailLogEntry['level']
  const context = contextOf(c)
  return {
    id: `${e.id}-log`,
    timestamp: e.timestamp,
    level,
    message,
    ...(context ? { context } : {}),
    raw: message,
    reporter: source(e)
  }
}

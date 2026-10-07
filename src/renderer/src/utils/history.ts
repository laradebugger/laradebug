import type { ExecutionResult, RunHistoryEntry, RunSummary } from '@shared/types'

/** What a run came to, for its history entry. */
export function summaryOf(result: ExecutionResult): RunSummary {
  const s: RunSummary = {
    status: result.status === 'ok' ? 'ok' : 'error',
    results: result.blocks.filter((b) => b.kind === 'expression').length,
    queries: result.sqlQueries.length,
    requests: result.httpRequests.length,
    warnings: result.blocks.filter((b) => b.kind === 'warning').length,
    ms: Math.round(result.executionTime)
  }
  if (s.status === 'error') {
    const short = (c: string) => c.slice(c.lastIndexOf('\\') + 1)
    const firstLine = result.exception?.message.split('\n')[0].trim()
    const line = result.exception
      ? firstLine
        ? `${short(result.exception.class)} · ${firstLine}`
        : short(result.exception.class)
      : result.parseError
        ? result.parseError.message.split('\n')[0]
        : result.stderr.split('\n').find((l) => l.trim()) || 'failed'
    s.line = line.trim()
  }
  return s
}

const count = (n: number, word: string) => (n === 0 ? null : `${n} ${word}${n === 1 ? '' : 's'}`)

/** `1 result · 2 queries · 18 ms` — zero counts left out, the time always there. */
export function summaryLine(s: RunSummary): string {
  const queries = s.queries === 0 ? null : s.queries === 1 ? '1 query' : `${s.queries} queries`
  return [
    count(s.results, 'result'),
    queries,
    count(s.requests, 'request'),
    count(s.warnings, 'warning'),
    `${s.ms} ms`
  ]
    .filter(Boolean)
    .join(' · ')
}

export interface DayGroup {
  label: string
  entries: RunHistoryEntry[]
}

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate()

// Fixed names, so the label does not depend on the ICU data of the Electron build ("Sept" vs "Sep")
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayLabel(d: Date, now: Date): string {
  if (sameDay(d, now)) return 'Today'
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  if (sameDay(d, yesterday)) return 'Yesterday'
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/** Entries by day, newest day first, in the order given inside a day. */
export function groupByDay(entries: RunHistoryEntry[], now = new Date()): DayGroup[] {
  const groups: DayGroup[] = []
  for (const e of entries) {
    const label = dayLabel(new Date(e.timestamp), now)
    const last = groups[groups.length - 1]
    if (last && last.label === label) last.entries.push(e)
    else groups.push({ label, entries: [e] })
  }
  return groups
}

/** `now`, `2 min` for today under an hour, otherwise the clock time. */
export function timeLabel(iso: string, now = new Date()): string {
  const d = new Date(iso)
  const minutes = Math.round((now.getTime() - d.getTime()) / 60000)
  if (sameDay(d, now) && minutes < 1) return 'now'
  if (sameDay(d, now) && minutes < 60) return `${minutes} min`
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

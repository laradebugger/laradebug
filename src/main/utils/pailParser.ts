import type { PailLogEntry } from '../../shared/types'

/**
 * Pail prints every log as a box. Plain: `┌ 20:35:55 INFO ───┐`, content lines between `│`
 * edges, `└──── artisan tinker ┘`. Verbose (`-v`/`-vv`, which the app uses so messages are not
 * truncated): the header carries the date, the content lines keep their own indentation and have
 * no right edge, and the footer has no `┘` but carries the context as ` • key: value` pairs.
 */
const HEADER = /^┌\s*(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}:\d{2}:\d{2})\s+(\w+)\s*─*/
const FOOTER = /^└─+\s*(.*?)\s*┘?\s*$/

export function isBoxHeader(line: string): boolean {
  return HEADER.test(line)
}

export function isBoxFooter(line: string): boolean {
  return /^└─+/.test(line) && FOOTER.test(line)
}

export type ParsedBox = Omit<PailLogEntry, 'id'> & { source?: string }

export function parseLevel(levelStr: string): PailLogEntry['level'] {
  switch (levelStr.toLowerCase()) {
    case 'debug':
      return 'debug'
    case 'notice':
      return 'notice'
    case 'warning':
    case 'warn':
      return 'warning'
    case 'error':
    case 'err':
      return 'error'
    case 'critical':
    case 'crit':
      return 'critical'
    case 'alert':
      return 'alert'
    case 'emergency':
    case 'emerg':
      return 'emergency'
    default:
      return 'info'
  }
}

/** The footer's tail: `artisan tinker • id: 1 • user: array (…)` → the source and the pairs. */
function parseFooter(text: string): { source?: string; context?: Record<string, unknown> } {
  const parts = text
    .split(' • ')
    .map((p) => p.trim())
    .filter(Boolean)
  if (parts.length === 0) return {}
  const [source, ...pairs] = parts
  const context: Record<string, unknown> = {}
  for (const pair of pairs) {
    const at = pair.indexOf(': ')
    if (at === -1) continue
    context[pair.slice(0, at)] = pair.slice(at + 2)
  }
  return { source, context: Object.keys(context).length ? context : undefined }
}

export function parsePailBox(lines: string[]): ParsedBox | null {
  if (lines.length < 2) return null
  const header = lines[0].match(HEADER)
  if (!header) return null
  const [, date, time, levelStr] = header

  // The date is only there in verbose mode; a time-only header is today
  const at = date ? new Date(`${date}T${time}`) : new Date()
  if (!date) {
    const [h, m, s] = time.split(':').map(Number)
    at.setHours(h, m, s, 0)
  }

  // Content: the lines between the edges, their left `│ ` removed, their right edge and padding
  // trimmed, their indentation kept; blank lines at either end dropped
  const content = lines.slice(1, -1).map((l) =>
    l
      .replace(/^│ ?/, '')
      .replace(/\s*│\s*$/, '')
      .trimEnd()
  )
  while (content.length && !content[0].trim()) content.shift()
  while (content.length && !content[content.length - 1].trim()) content.pop()

  const footer = lines[lines.length - 1].match(FOOTER)
  const { source, context } = parseFooter(footer?.[1] ?? '')

  return {
    timestamp: at.toISOString(),
    level: parseLevel(levelStr),
    message: content.join('\n'),
    ...(context ? { context } : {}),
    ...(source ? { source } : {}),
    raw: lines.join('\n')
  }
}

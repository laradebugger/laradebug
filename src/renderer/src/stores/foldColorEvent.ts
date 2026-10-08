import type { DebuggerEvent } from './debuggerStore'

function colorToLevel(color: string): 'error' | 'warning' | undefined {
  if (color === 'red') return 'error'
  if (color === 'orange') return 'warning'
  return undefined
}

/**
 * Ray and LaraDumps send `->color('red')` and `->label('x')` as separate payloads sharing the
 * dump's id. Fold them onto that dump (its `color`, `level` for red/orange, `label`) instead of
 * listing them; one that arrives with no dump to fold onto is dropped. Returns true when the
 * incoming event is not to be listed.
 */
export function foldEvent(events: DebuggerEvent[], incoming: DebuggerEvent): boolean {
  if (incoming.type === 'validate' || incoming.type === 'json_validate') {
    const dump = [...events].reverse().find((e) => e.id === incoming.id)
    if (dump) dump.check = checkOf(dump, incoming)
    return true
  }
  if (incoming.type !== 'color' && incoming.type !== 'label') return false
  const value = typeof incoming.content === 'string' ? incoming.content : (incoming.label ?? '')
  // a colour it cannot read is listed rather than swallowed
  if (incoming.type === 'color' && !value) return false
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.id !== incoming.id) continue
    if (incoming.type === 'color') {
      if (value) {
        e.color = value
        const level = colorToLevel(value)
        if (level) e.level = level
      }
    } else if (value) {
      e.label = value
    }
    return true
  }
  return true
}

/** The dump as the text a check reads (LaraDumps checks its own dump text the same way) */
function textOf(e: DebuggerEvent): string {
  if (typeof e.content === 'string') return e.content
  return JSON.stringify(e.content) ?? ''
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** ds()->isJson(): whether the dump is JSON; ds()->contains('x'): whether its text has x */
function checkOf(dump: DebuggerEvent, check: DebuggerEvent): { label: string; ok: boolean } {
  if (check.type === 'json_validate') {
    if (dump.type === 'json') return { label: 'JSON', ok: typeof dump.content !== 'string' }
    try {
      JSON.parse(textOf(dump))
      return { label: 'JSON', ok: true }
    } catch {
      return { label: 'JSON', ok: false }
    }
  }
  const c = (check.content ?? {}) as {
    content?: unknown
    is_case_sensitive?: boolean
    is_whole_word?: boolean
  }
  const word = String(c.content ?? '')
  const pattern = c.is_whole_word ? `\\b${escapeRe(word)}\\b` : escapeRe(word)
  const ok = new RegExp(pattern, c.is_case_sensitive ? '' : 'i').test(textOf(dump))
  return { label: `contains '${word}'`, ok }
}

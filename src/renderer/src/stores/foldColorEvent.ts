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

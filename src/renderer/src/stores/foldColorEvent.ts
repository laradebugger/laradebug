import type { DebuggerEvent } from './debuggerStore'

function colorToLevel(color: string): 'error' | 'warning' | null {
  if (color === 'red') return 'error'
  if (color === 'orange') return 'warning'
  return null
}

/**
 * Ray/LaraDumps send `->color('red')` as a separate payload sharing the original's uuid.
 * Fold it onto its sibling as a severity `level` instead of listing it as its own event.
 * Returns true when folded (caller should not push the color event).
 */
export function foldColorEvent(events: DebuggerEvent[], incoming: DebuggerEvent): boolean {
  if (incoming.type !== 'color') return false
  const color = typeof incoming.content === 'string' ? incoming.content : null
  if (!color) return false
  const level = colorToLevel(color)
  if (!level) return false
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].id === incoming.id && events[i].type !== 'color') {
      events[i].level = level
      return true
    }
  }
  return false
}

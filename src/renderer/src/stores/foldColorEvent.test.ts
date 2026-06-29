import { describe, it, expect } from 'vitest'
import { foldColorEvent } from './foldColorEvent'
import type { DebuggerEvent } from './debuggerStore'

const log = (id: string): DebuggerEvent => ({ id, timestamp: '', type: 'application_log', content: { value: 'x' } })
const color = (id: string, c: string): DebuggerEvent => ({ id, timestamp: '', type: 'color', content: c })

describe('foldColorEvent', () => {
  it('folds a red color onto the prior same-uuid event and reports folded', () => {
    const events = [log('uuid-1')]
    const folded = foldColorEvent(events, color('uuid-1', 'red'))
    expect(folded).toBe(true)
    expect(events).toHaveLength(1)
    expect(events[0].level).toBe('error')
  })

  it('maps orange to warning', () => {
    const events = [log('uuid-2')]
    foldColorEvent(events, color('uuid-2', 'orange'))
    expect(events[0].level).toBe('warning')
  })

  it('does not fold non-color events', () => {
    expect(foldColorEvent([log('a')], log('a'))).toBe(false)
  })

  it('does not fold a color with no matching sibling', () => {
    expect(foldColorEvent([log('a')], color('b', 'red'))).toBe(false)
  })
})

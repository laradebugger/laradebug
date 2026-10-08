import { describe, it, expect } from 'vitest'
import { foldEvent } from './foldColorEvent'
import type { DebuggerEvent } from './debuggerStore'

const log = (id: string): DebuggerEvent => ({ id, timestamp: '', type: 'log', content: 'x' })
const color = (id: string, c: string): DebuggerEvent => ({
  id,
  timestamp: '',
  type: 'color',
  content: c
})
const label = (id: string, l: string): DebuggerEvent => ({
  id,
  timestamp: '',
  type: 'label',
  content: l,
  label: l
})

describe('foldEvent', () => {
  it('a colour sets the colour of its dump; red and orange also set the level', () => {
    const events = [log('a'), log('b'), log('c')]
    expect(foldEvent(events, color('a', 'red'))).toBe(true)
    foldEvent(events, color('b', 'orange'))
    foldEvent(events, color('c', 'green'))
    expect(events.map((e) => [e.color, e.level])).toEqual([
      ['red', 'error'],
      ['orange', 'warning'],
      ['green', undefined]
    ])
    expect(events).toHaveLength(3)
  })

  it('a label sets the label of its dump, for ray and LaraDumps alike', () => {
    const events = [log('ray-uuid'), log('ld-id')]
    expect(foldEvent(events, label('ray-uuid', 'invoice'))).toBe(true)
    foldEvent(events, { ...label('ld-id', 'queue'), source: 'laradumps' })
    expect(events.map((e) => e.label)).toEqual(['invoice', 'queue'])
  })

  it('a label or colour with no dump yet is dropped, never listed', () => {
    expect(foldEvent([log('a')], color('b', 'red'))).toBe(true)
    expect(foldEvent([log('a')], label('b', 'x'))).toBe(true)
  })

  it('anything else is not folded', () => {
    expect(foldEvent([log('a')], log('a'))).toBe(false)
  })

  it('a colour it cannot read is listed, never swallowed', () => {
    expect(
      foldEvent([log('a')], { id: 'a', timestamp: '', type: 'color', content: { color: 'red' } })
    ).toBe(false)
  })
})

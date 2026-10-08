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

  it('ds()->contains() and ->isJson() fold onto their dump as a check, read against its text', () => {
    const dump = (id: string, type: string, content: unknown): DebuggerEvent => ({
      id,
      timestamp: '',
      type,
      content
    })
    const check = (id: string, type: string, content: unknown = null): DebuggerEvent => ({
      id,
      timestamp: '',
      type,
      content
    })
    const events = [
      dump('a', 'dump', 'hello world'),
      dump('b', 'dump', 'Hello World'),
      dump('c', 'json', { a: 1 }),
      dump('d', 'dump', 'not json'),
      dump('e', 'dump', 'swordfish')
    ]
    const contains = (word: string, extra = {}) => ({
      type: 'contains',
      content: word,
      is_case_sensitive: false,
      is_whole_word: false,
      ...extra
    })
    expect(foldEvent(events, check('a', 'validate', contains('world')))).toBe(true)
    foldEvent(events, check('b', 'validate', contains('world', { is_case_sensitive: true })))
    foldEvent(events, check('c', 'json_validate'))
    foldEvent(events, check('d', 'json_validate'))
    foldEvent(events, check('e', 'validate', contains('word', { is_whole_word: true })))
    expect(events.map((e) => e.check)).toEqual([
      { label: "contains 'world'", ok: true },
      { label: "contains 'world'", ok: false },
      { label: 'JSON', ok: true },
      { label: 'JSON', ok: false },
      { label: "contains 'word'", ok: false }
    ])
    expect(events).toHaveLength(5)
    // a check with no dump to fold onto is dropped
    expect(foldEvent(events, check('zzz', 'json_validate'))).toBe(true)
  })
})

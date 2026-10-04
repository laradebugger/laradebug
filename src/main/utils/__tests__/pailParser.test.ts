import { describe, it, expect } from 'vitest'
import { isBoxHeader, isBoxFooter, parsePailBox } from '../pailParser'

const plainBox = [
  '┌ 20:35:55 INFO ───────────────────────────────────────────────────────────────┐',
  '│ hello info                                                                   │',
  '└────────────────────────────────────────────────────────────── artisan tinker ┘'
]
const verboseArray = [
  '┌ 2026-10-04 20:55:42 WARNING ──────────────────────────────────────────────────',
  '│ ',
  'array (                                                     ',
  '  0 =>                                                      ',
  '  array (                                                   ',
  "    'id' => 1,                                              ",
  "    'name' => 'Sally Dicki',                                ",
  '  ),                                                        ',
  ')                                                           ',
  '└─────────────────────────────────────────────────────────────── artisan tinker '
]
const verboseContext = [
  '┌ 2026-10-04 20:56:10 INFO ─────────────────────────────────────────────────────',
  '│ checked                                                                       ',
  "└────────────────── artisan tinker • id: 1 • user: array ( 'name' => 'Sally', ) "
]

describe('pail box parser', () => {
  it('recognises both box shapes: the padded one and the verbose one without a right edge', () => {
    expect(isBoxHeader(plainBox[0])).toBe(true)
    expect(isBoxHeader(verboseArray[0])).toBe(true)
    expect(isBoxHeader('│ hello')).toBe(false)
    expect(isBoxFooter(plainBox[2])).toBe(true)
    expect(isBoxFooter(verboseArray[9])).toBe(true)
    expect(isBoxFooter(verboseContext[2])).toBe(true)
    expect(isBoxFooter('└ not a footer')).toBe(false)
  })

  it('parses the plain box: time-only header, the message between the edges', () => {
    const e = parsePailBox(plainBox)!
    expect(e.level).toBe('info')
    expect(e.message).toBe('hello info')
    expect(e.source).toBe('artisan tinker')
    expect(e.context).toBeUndefined()
    expect(new Date(e.timestamp).getHours()).toBe(20)
  })

  it('keeps a multi-line message whole, with its indentation, and dates it from the verbose header', () => {
    const e = parsePailBox(verboseArray)!
    expect(e.level).toBe('warning')
    expect(e.message).toBe(
      [
        'array (',
        '  0 =>',
        '  array (',
        "    'id' => 1,",
        "    'name' => 'Sally Dicki',",
        '  ),',
        ')'
      ].join('\n')
    )
    expect(e.timestamp).toBe(new Date('2026-10-04T20:55:42').toISOString())
  })

  it('reads the context pairs off the verbose footer', () => {
    const e = parsePailBox(verboseContext)!
    expect(e.message).toBe('checked')
    expect(e.source).toBe('artisan tinker')
    expect(e.context).toEqual({ id: '1', user: "array ( 'name' => 'Sally', )" })
  })
})

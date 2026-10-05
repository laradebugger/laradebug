import { describe, it, expect } from 'vitest'
import { diffLines, hunks, diffStats } from './diff'

describe('diffLines', () => {
  it('finds an insertion in the middle', () => {
    const d = diffLines('a\nb\nc', 'a\nb\nx\nc')
    expect(d.map((l) => l.kind + ':' + l.text)).toEqual(['same:a', 'same:b', 'add:x', 'same:c'])
    expect(d[2]).toMatchObject({ a: null, b: 3 })
  })

  it('finds a deletion and a change', () => {
    expect(diffLines('a\nb\nc', 'a\nc').map((l) => l.kind)).toEqual(['same', 'del', 'same'])
    expect(diffLines('a\nb\nc', 'a\nB\nc').map((l) => l.kind)).toEqual([
      'same',
      'del',
      'add',
      'same'
    ])
  })

  it('returns only same lines for identical text and handles empty sides', () => {
    expect(diffLines('a\nb', 'a\nb').every((l) => l.kind === 'same')).toBe(true)
    expect(diffLines('', 'a\nb').map((l) => l.kind)).toEqual(['add', 'add'])
    expect(diffLines('a', '').map((l) => l.kind)).toEqual(['del'])
  })

  it('gives up on huge inputs with a replace-all diff instead of an O(n·m) table', () => {
    const big = Array.from({ length: 3001 }, (_, i) => `l${i}`).join('\n')
    const d = diffLines(big, big + '\nmore')
    expect(d.filter((l) => l.kind === 'del')).toHaveLength(3001)
    expect(d.filter((l) => l.kind === 'add')).toHaveLength(3002)
  })
})

describe('hunks', () => {
  it('cuts the diff into hunks with three lines of context and unified headers', () => {
    const a = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join('\n')
    const b = a
      .split('\n')
      .map((l, i) => (i === 9 ? 'changed' : l))
      .join('\n')
    const h = hunks(diffLines(a, b))
    expect(h).toHaveLength(1)
    expect(h[0].header).toBe('@@ -7,7 +7,7 @@')
    expect(h[0].lines.map((l) => l.kind)).toEqual([
      'same',
      'same',
      'same',
      'del',
      'add',
      'same',
      'same',
      'same'
    ])
  })

  it('merges changes closer than twice the context and returns none for identical text', () => {
    const a = Array.from({ length: 20 }, (_, i) => `l${i}`).join('\n')
    const b = a
      .split('\n')
      .map((l, i) => (i === 5 || i === 9 ? l + '!' : l))
      .join('\n')
    expect(hunks(diffLines(a, b))).toHaveLength(1)
    expect(hunks(diffLines(a, a))).toEqual([])
  })

  it('keeps two far-apart changes in two hunks', () => {
    const a = Array.from({ length: 40 }, (_, i) => `l${i}`).join('\n')
    const b = a
      .split('\n')
      .map((l, i) => (i === 2 || i === 30 ? l + '!' : l))
      .join('\n')
    const h = hunks(diffLines(a, b))
    expect(h).toHaveLength(2)
    expect(h[0].header).toBe('@@ -1,6 +1,6 @@')
    expect(h[1].header).toBe('@@ -28,7 +28,7 @@')
  })
})

describe('diffStats', () => {
  it('counts added and removed lines', () => {
    expect(diffStats(diffLines('a\nb', 'a\nc\nd'))).toEqual({ added: 2, removed: 1 })
  })
})

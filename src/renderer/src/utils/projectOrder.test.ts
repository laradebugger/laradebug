import { describe, it, expect } from 'vitest'
import { byRecent } from './projectOrder'

const p = (name: string, lastOpened?: string) => ({ name, lastOpened }) as never

describe('byRecent', () => {
  it('newest first; a project without a date (or a broken one) goes last, by name', () => {
    const list = [
      p('zeta'),
      p('old', '2026-01-01T00:00:00Z'),
      p('alpha', 'not a date'),
      p('new', '2026-10-01T00:00:00Z'),
      p('beta')
    ]
    expect([...list].sort(byRecent).map((x: { name: string }) => x.name)).toEqual([
      'new',
      'old',
      'alpha',
      'beta',
      'zeta'
    ])
  })
  it('two projects opened at the same moment keep a fixed order (by name)', () => {
    const t = '2026-05-05T00:00:00Z'
    expect([p('b', t), p('a', t)].sort(byRecent).map((x: { name: string }) => x.name)).toEqual([
      'a',
      'b'
    ])
  })
})

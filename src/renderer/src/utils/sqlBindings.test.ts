import { describe, it, expect } from 'vitest'
import { inlineBindings } from './sqlBindings'

describe('inlineBindings', () => {
  it('replaces placeholders in order with quoted strings, bare numbers, null and booleans', () => {
    expect(
      inlineBindings('select * from t where a = ? and b = ? and c = ? and d = ? and e = ?', [
        'x',
        3,
        null,
        true,
        2.5
      ])
    ).toBe("select * from t where a = 'x' and b = 3 and c = null and d = 1 and e = 2.5")
  })

  it('doubles a quote inside a value and ignores a ? inside a string literal or a comment', () => {
    expect(
      inlineBindings("select * from t where note = 'why?' and name = ? -- really?\n and x = ?", [
        "O'Brien",
        1
      ])
    ).toBe("select * from t where note = 'why?' and name = 'O''Brien' -- really?\n and x = 1")
    expect(inlineBindings('select "a?" from t where b = ?', [2])).toBe(
      'select "a?" from t where b = 2'
    )
  })

  it('leaves extra placeholders alone and dates as strings', () => {
    expect(inlineBindings('a = ? and b = ?', ['2026-10-05 10:00:00'])).toBe(
      "a = '2026-10-05 10:00:00' and b = ?"
    )
  })
})

import { describe, it, expect } from 'vitest'
import { fieldRanges } from './snippetDecorations'

describe('fieldRanges', () => {
  it('finds each numbered field, never a PHP variable', () => {
    const code = "a(${1:'f'}) $x $2 ${2}"
    expect(fieldRanges(code)).toEqual([
      { start: 2, end: 10 },
      { start: 18, end: 22 }
    ])
  })
})

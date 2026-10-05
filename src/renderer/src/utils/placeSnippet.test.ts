import { describe, it, expect } from 'vitest'
import { placeSnippet } from './placeSnippet'

describe('placeSnippet', () => {
  const code = '$q->limit(${1:5});'
  it('at the start of a filled line: before it, with a newline, never glued on', () => {
    expect(placeSnippet({ hasSelection: false, column: 1, lineLength: 12 }, code)).toEqual({
      where: 'cursor',
      text: '\\$q->limit(${1:5});\n'
    })
  })
  it('inside a statement: on its own line below', () => {
    expect(placeSnippet({ hasSelection: false, column: 5, lineLength: 12 }, code)).toEqual({
      where: 'lineEnd',
      text: '\n\\$q->limit(${1:5});'
    })
  })
  it('on an empty line or over a selection: as is', () => {
    expect(placeSnippet({ hasSelection: false, column: 1, lineLength: 0 }, code).text).toBe(
      '\\$q->limit(${1:5});'
    )
    expect(placeSnippet({ hasSelection: true, column: 3, lineLength: 12 }, code).where).toBe(
      'selection'
    )
  })
})

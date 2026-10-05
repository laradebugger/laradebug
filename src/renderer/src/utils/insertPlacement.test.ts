import { describe, it, expect } from 'vitest'
import { insertPlacement } from './insertPlacement'

describe('insertPlacement', () => {
  it('replaces a selection in place', () => {
    expect(insertPlacement({ hasSelection: true, column: 5, lineLength: 20 }, 'x')).toEqual({
      where: 'selection',
      text: 'x'
    })
  })

  it('inserts at the cursor on an empty line or at a line boundary', () => {
    expect(insertPlacement({ hasSelection: false, column: 1, lineLength: 0 }, 'x')).toEqual({
      where: 'cursor',
      text: 'x'
    })
    expect(insertPlacement({ hasSelection: false, column: 1, lineLength: 12 }, 'x')).toEqual({
      where: 'cursor',
      text: 'x\n'
    })
    expect(insertPlacement({ hasSelection: false, column: 13, lineLength: 12 }, 'x')).toEqual({
      where: 'cursor',
      text: '\nx'
    })
  })

  it('goes on its own line below when the cursor sits inside a statement', () => {
    expect(insertPlacement({ hasSelection: false, column: 6, lineLength: 12 }, 'x')).toEqual({
      where: 'lineEnd',
      text: '\nx'
    })
  })
})

import { describe, it, expect } from 'vitest'
import type { ExecutionResult } from '@shared/types'
import { originLines, statementAt, hoverLineDecorations, originMatches } from './hoverTrace'

const result = {
  blocks: [
    { kind: 'expression', index: 1, line: 3 },
    { kind: 'warning', line: 12 },
    { kind: 'expression', index: 2, line: 7 },
    { kind: 'output', text: 'x' }
  ],
  sqlQueries: [{ origin: { line: 7, block: 2 } }, { origin: { line: 9, block: null } }, {}],
  httpRequests: [{ origin: { line: 14, block: null } }]
} as unknown as ExecutionResult

describe('hoverTrace', () => {
  it('collects the lines a run reported anything on, sorted and unique', () => {
    expect(originLines(result)).toEqual([3, 7, 9, 12, 14])
    expect(originLines(null)).toEqual([])
  })

  it("adds the lines the run's dumps came from, so a ray() / ds() line lights its dump", () => {
    expect(originLines(result, [5, 7, undefined])).toEqual([3, 5, 7, 9, 12, 14])
    expect(originLines(null, [2])).toEqual([2])
  })

  it('resolves a mouse line to the statement that starts at or above it', () => {
    const lines = [3, 7, 12]
    expect(statementAt(3, lines)).toBe(3)
    expect(statementAt(8, lines)).toBe(7) // inside a multi-line statement
    expect(statementAt(40, lines)).toBe(12)
    expect(statementAt(2, lines)).toBeNull() // above the first
    expect(statementAt(5, [])).toBeNull()
  })

  it('decorates the hovered line and nothing for no hover or a line outside the model', () => {
    expect(hoverLineDecorations(null, 10)).toEqual([])
    expect(hoverLineDecorations(11, 10)).toEqual([])
    expect(hoverLineDecorations(4, 10)).toEqual([
      {
        range: { startLineNumber: 4, startColumn: 1, endLineNumber: 4, endColumn: 1 },
        options: {
          isWholeLine: true,
          className: 'run-line-hover',
          lineNumberClassName: 'run-gutter-hover'
        }
      }
    ])
  })

  it('matches an origin by block when the hover has one, else by line', () => {
    expect(originMatches({ line: 7, block: 2 }, { line: 7, block: 2 })).toBe(true)
    expect(originMatches({ line: 7, block: 2 }, { line: 7, block: 3 })).toBe(false)
    expect(originMatches({ line: 7, block: 2 }, { line: 7, block: null })).toBe(true) // from the editor
    expect(originMatches({ line: 9, block: null }, { line: 9, block: null })).toBe(true)
    expect(originMatches({ line: 9, block: null }, { line: 8, block: null })).toBe(false)
    expect(originMatches(undefined, { line: 9, block: null })).toBe(false)
  })
})

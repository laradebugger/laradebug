import { describe, it, expect } from 'vitest'
import { runLineDecorations } from './runMarkers'

describe('runLineDecorations', () => {
  it('marks a warning line and an error line by their class, whole line, within the model', () => {
    const d = runLineDecorations(
      [
        { line: 5, message: 'Undefined array key', severity: 'warning' },
        { line: 2, message: 'boom', severity: 'error' },
        { line: 40, message: 'past the end', severity: 'error' }
      ],
      7
    )
    expect(d).toHaveLength(2)
    expect(d[0].range).toEqual({
      startLineNumber: 5,
      startColumn: 1,
      endLineNumber: 5,
      endColumn: 1
    })
    expect(d[0].options).toMatchObject({
      isWholeLine: true,
      inlineClassName: 'run-line-warning',
      lineNumberClassName: 'run-gutter-warning'
    })
    expect(d[1].options).toMatchObject({
      inlineClassName: 'run-line-error',
      lineNumberClassName: 'run-gutter-error'
    })
  })
})

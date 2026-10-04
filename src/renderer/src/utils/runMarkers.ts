/** A line the last run failed or warned on, as the editor marks it. */
export interface RunMarker {
  line: number
  message: string
  severity: 'error' | 'warning'
}

export interface RunLineDecoration {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }
  options: { isWholeLine: true; inlineClassName: string; lineNumberClassName: string }
}

/**
 * The board's treatment of a marked line: the line number in the colour of the problem and a wavy
 * underline across the statement (the classes live in main.css). Monaco's markers carry the
 * message; these carry the look. Lines outside the model are left out.
 */
export function runLineDecorations(markers: RunMarker[], lineCount: number): RunLineDecoration[] {
  return markers
    .filter((m) => m.line >= 1 && m.line <= lineCount)
    .map((m) => ({
      range: { startLineNumber: m.line, startColumn: 1, endLineNumber: m.line, endColumn: 1 },
      options: {
        isWholeLine: true,
        inlineClassName: `run-line-${m.severity}`,
        lineNumberClassName: `run-gutter-${m.severity}`
      }
    }))
}

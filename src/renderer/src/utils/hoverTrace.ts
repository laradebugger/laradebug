import type { ExecutionResult, RunOrigin } from '@shared/types'

/**
 * The hover trail between the code and what a statement did. A hover is a `RunOrigin`: the rows
 * and chips set one with their block, the editor sets one by line alone (block null), since a
 * mouse line is resolved to the statement that starts at or above it.
 */

/**
 * Every line the run reported something on: shown results, warnings, queries, requests, and the
 * lines its dumps came from (ray() and ds() report theirs on their own, outside the run's records).
 */
export function originLines(
  result: ExecutionResult | null,
  dumpLines: (number | undefined)[] = []
): number[] {
  const lines = new Set<number>()
  for (const l of dumpLines) if (l) lines.add(l)
  if (!result) return [...lines].sort((a, b) => a - b)
  for (const block of result.blocks) {
    if ((block.kind === 'expression' || block.kind === 'warning') && block.line)
      lines.add(block.line)
  }
  for (const q of result.sqlQueries) if (q.origin) lines.add(q.origin.line)
  for (const r of result.httpRequests) if (r.origin) lines.add(r.origin.line)
  return [...lines].sort((a, b) => a - b)
}

/** The statement a mouse line belongs to: the greatest origin line at or above it, if any. */
export function statementAt(line: number, lines: number[]): number | null {
  let found: number | null = null
  for (const l of lines) {
    if (l > line) break
    found = l
  }
  return found
}

export interface HoverDecoration {
  range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }
  options: { isWholeLine: true; className: string; lineNumberClassName: string }
}

/** The hovered statement's line in the editor: a tinted line and number (classes in main.css). */
export function hoverLineDecorations(line: number | null, lineCount: number): HoverDecoration[] {
  if (line === null || line < 1 || line > lineCount) return []
  return [
    {
      range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
      options: {
        isWholeLine: true,
        className: 'run-line-hover',
        lineNumberClassName: 'run-gutter-hover'
      }
    }
  ]
}

/** Whether a record's origin is the hovered one: by block when the hover names one, else by line. */
export function originMatches(origin: RunOrigin | undefined, hover: RunOrigin): boolean {
  if (!origin) return false
  return hover.block !== null ? origin.block === hover.block : origin.line === hover.line
}

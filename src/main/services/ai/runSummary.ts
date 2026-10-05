import { EDIT_FIRST_MESSAGE, type ExecutionResult } from '../../../shared/types'

export const DECLINED_TEXT = 'The user declined to run this code.'
export const CANCELLED_TEXT = 'The run was cancelled by the user.'
export const STAGED_TEXT =
  'The change was staged in the grid as pending edits; the user will commit or discard it there.'

/** The texts a run request comes back as when nothing ran: the user said no, stopped, or took the code to the editor */
export function isDeclinedText(text: string): boolean {
  return text === DECLINED_TEXT || text === CANCELLED_TEXT || text === EDIT_FIRST_MESSAGE
}

const RESULTS_CAP = 4 * 1024
const OUTPUT_CAP = 2 * 1024
const QUERIES_CAP = 1024
const TOTAL_CAP = 8 * 1024
const MAX_QUERIES = 10
const MAX_VENDOR_FRAMES = 5
const TRUNCATED = '… (truncated)'

function cap(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}${TRUNCATED}`
}

function indent(text: string): string {
  return text
    .replace(/\n+$/, '')
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n')
}

/** What the model is told after an approved run. */
export function summarizeRun(result: ExecutionResult): string {
  const lines: string[] = []

  if (result.status === 'cancelled') return 'Status: cancelled by the user'
  if (result.status === 'timeout') {
    return `Status: stopped after ${Math.round(result.executionTime / 1000)} s (timeout)`
  }

  if (result.parseError) {
    lines.push(
      `Status: parse error — ${result.parseError.message} (line ${result.parseError.line})`
    )
  } else if (result.exception) {
    const e = result.exception
    const where = e.line ? ` (line ${e.line})` : ''
    lines.push(`Status: exception — ${e.class}: ${e.message}${where}`)
    const user = e.frames.filter((f) => f.isUser)
    const vendor = e.frames.filter((f) => !f.isUser).slice(0, MAX_VENDOR_FRAMES)
    for (const f of [...user, ...vendor]) {
      lines.push(`  ${f.file}:${f.line}${f.call ? ` ${f.call}` : ''}`)
    }
  } else if (result.status === 'error') {
    lines.push(
      result.exitCode !== null && result.exitCode !== 0
        ? `Status: PHP exited with code ${result.exitCode}`
        : 'Status: run failed'
    )
    if (result.stderr.trim()) lines.push('Stderr:', indent(cap(result.stderr, OUTPUT_CAP)))
    if (result.blocks.length === 0) return lines.join('\n')
  } else {
    lines.push(`Status: ok (${result.executionTime} ms)`)
  }

  const expressions = result.blocks.filter((b) => b.kind === 'expression')
  if (expressions.length) {
    const body = expressions
      .map((b) => `#${b.index} ${b.label} → ${b.text.replace(/\n+$/, '')}`)
      .join('\n')
    lines.push('Results:', indent(cap(body, RESULTS_CAP)))
  }

  const printed = result.blocks
    .filter((b) => b.kind === 'output')
    .map((b) => b.text)
    .join('')
  if (printed.trim()) lines.push('Printed output:', indent(cap(printed, OUTPUT_CAP)))

  const warnings = result.blocks.filter((b) => b.kind === 'warning')
  if (warnings.length) {
    lines.push('Warnings:')
    for (const w of warnings) {
      lines.push(`  ${w.level}${w.line ? ` (line ${w.line})` : ''}: ${w.message}`)
    }
  }

  if (result.sqlQueries.length) {
    const shown = result.sqlQueries.slice(0, MAX_QUERIES).map((q) => q.query)
    lines.push(`Queries (${result.sqlQueries.length}):`, indent(cap(shown.join('\n'), QUERIES_CAP)))
  }

  return cap(lines.join('\n'), TOTAL_CAP)
}

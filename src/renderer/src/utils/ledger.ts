import type { ExecutionResult } from '@shared/types'
import type { ViewBlock } from './resultView'
import { summary } from './valueTree'

/** What a result row can point at: the captures its statement made. */
export interface RowChips {
  queries: number
  queryMs: number
  requests: number
  requestMs: number
  warnings: number
}

const round2 = (n: number) => Math.round(n * 100) / 100

export function chipsFor(result: ExecutionResult, index: number): RowChips {
  const chips: RowChips = { queries: 0, queryMs: 0, requests: 0, requestMs: 0, warnings: 0 }
  for (const q of result.sqlQueries) {
    if (q.origin?.block === index) {
      chips.queries++
      chips.queryMs += q.time
    }
  }
  for (const r of result.httpRequests) {
    if (r.origin?.block === index) {
      chips.requests++
      chips.requestMs += r.duration ?? 0
    }
  }
  for (const b of result.blocks) {
    if (b.kind === 'warning' && b.origin?.block === index) chips.warnings++
  }
  chips.queryMs = round2(chips.queryMs)
  return chips
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${round2(ms)} ms` : `${(ms / 1000).toFixed(1)} s`
}

const INLINE_STRING = 60

/** A row starts open when its value does not fit on its own line. */
export function defaultOpen(block: ViewBlock): boolean {
  const v = block.value
  if (!v) return block.text.trim().includes('\n')
  switch (v.t) {
    case 'array':
    case 'object':
    case 'model':
    case 'collection':
      return true
    case 'string':
      return v.cut === true || v.len > INLINE_STRING || v.v.includes('\n')
    default:
      return false
  }
}

/** The value as one line, for the minimised row and the Output strip. */
export function inlineValue(block: ViewBlock): string {
  if (block.value) return summary(block.value)
  return block.text.trim().split('\n')[0] ?? ''
}

/** The Output panel's collapsed line: the last row, in one line. */
export function collapsedLine(result: ExecutionResult | null): string {
  if (!result || result.blocks.length === 0) return ''
  const last = result.blocks[result.blocks.length - 1]
  if (last.kind === 'expression') {
    const value = last.value ? summary(last.value) : (last.text.trim().split('\n')[0] ?? '')
    return `#${last.index} ${last.label} → ${value}`
  }
  if (last.kind === 'warning') {
    return `! ${last.line ? `line ${last.line} ` : ''}${last.message}`
  }
  const lines = last.text.trim().split('\n').length
  return `printed ${lines} line${lines === 1 ? '' : 's'}`
}

/** One-line form of a query for its row and the Queries strip. */
export function shapeOf(sql: string): string {
  return sql.replace(/\s+/g, ' ').trim()
}

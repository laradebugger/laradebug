import type { ExecutionResult, ValueNode } from '@shared/types'

export interface ViewBlock {
  key: string
  kind: 'expression' | 'output' | 'warning'
  index: number | null
  label: string // the expression source, or the warning level
  line: number | null
  text: string
  value?: ValueNode // the captured tree, on expression blocks that have one
}

/** Blocks as the output panel renders them, with keys that survive re-renders. */
export function viewBlocks(result: ExecutionResult | null): ViewBlock[] {
  if (!result) return []
  let outputs = 0
  let warnings = 0
  return result.blocks.map((block) => {
    if (block.kind === 'expression') {
      return {
        key: `e${block.index}`,
        kind: 'expression' as const,
        index: block.index,
        label: block.label,
        line: block.line,
        text: block.text,
        value: block.value
      }
    }
    if (block.kind === 'warning') {
      return {
        key: `w${++warnings}`,
        kind: 'warning' as const,
        index: null,
        label: block.level,
        line: block.line,
        text: block.message
      }
    }
    return {
      key: `o${++outputs}`,
      kind: 'output' as const,
      index: null,
      label: '',
      line: null,
      text: block.text
    }
  })
}

/** The strip above the blocks that says what went wrong, or null when nothing did. */
export function headline(
  result: ExecutionResult | null
): { tone: 'error' | 'warning'; text: string } | null {
  if (!result) return null
  if (result.status === 'cancelled') return { tone: 'warning', text: 'Cancelled' }
  if (result.status === 'timeout') {
    return { tone: 'warning', text: `Stopped after ${Math.round(result.executionTime / 1000)} s` }
  }
  if (result.status !== 'error') return null
  if (result.parseError) {
    return { tone: 'error', text: `Parse error on line ${result.parseError.line}` }
  }
  if (result.exception) return { tone: 'error', text: result.exception.class }
  if (result.exitCode !== null && result.exitCode !== 0) {
    return { tone: 'error', text: `PHP exited with code ${result.exitCode}` }
  }
  return { tone: 'error', text: 'Run failed' }
}

import { describe, it, expect } from 'vitest'
import { viewBlocks, headline } from './resultView'
import { errorResult } from '../stores/sessionStore'
import type { ExecutionResult } from '@shared/types'

function result(partial: Partial<ExecutionResult>): ExecutionResult {
  return { ...errorResult(''), status: 'ok', ...partial }
}

describe('viewBlocks', () => {
  it('gives every block a stable key and keeps the order', () => {
    const blocks = viewBlocks(
      result({
        blocks: [
          { kind: 'expression', index: 1, label: '$x', line: 1, text: '1' },
          { kind: 'output', text: 'printed' },
          { kind: 'expression', index: 2, label: '$y', line: 2, text: '2' }
        ]
      })
    )

    expect(blocks.map((b) => b.key)).toEqual(['e1', 'o1', 'e2'])
    expect(blocks[1]).toMatchObject({ kind: 'output', index: null, text: 'printed' })
  })

  it('keys warning blocks separately', () => {
    const blocks = viewBlocks(
      result({
        blocks: [
          { kind: 'warning', level: 'Notice', message: 'n', line: 1, file: 'your code' },
          { kind: 'warning', level: 'Warning', message: 'w', line: null, file: null }
        ]
      })
    )

    expect(blocks.map((b) => b.key)).toEqual(['w1', 'w2'])
    expect(blocks[0]).toMatchObject({ kind: 'warning', label: 'Notice', text: 'n', line: 1 })
  })

  it('is empty for no result', () => {
    expect(viewBlocks(null)).toEqual([])
  })
})

describe('headline', () => {
  it('names a parse error with its line', () => {
    expect(headline(result({ status: 'error', parseError: { message: 'x', line: 3 } }))).toEqual({
      tone: 'error',
      text: 'Parse error on line 3'
    })
  })

  it('names an exception', () => {
    const exception = {
      class: 'RuntimeException',
      message: 'boom',
      line: 2,
      frames: [],
      previous: null
    }
    expect(headline(result({ status: 'error', exception }))).toEqual({
      tone: 'error',
      text: 'RuntimeException'
    })
  })

  it('reports a cancelled run and a timeout', () => {
    expect(headline(result({ status: 'cancelled' }))).toEqual({
      tone: 'warning',
      text: 'Cancelled'
    })
    expect(headline(result({ status: 'timeout', executionTime: 30012 }))).toEqual({
      tone: 'warning',
      text: 'Stopped after 30 s'
    })
  })

  it('reports a process that failed before the runner could say why', () => {
    expect(headline(result({ status: 'error', exitCode: 255 }))).toEqual({
      tone: 'error',
      text: 'PHP exited with code 255'
    })
  })

  it('is empty for a successful run', () => {
    expect(headline(result({}))).toBeNull()
    expect(headline(null)).toBeNull()
  })
})

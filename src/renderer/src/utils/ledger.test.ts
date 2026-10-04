import { describe, it, expect } from 'vitest'
import type { ExecutionResult } from '@shared/types'
import { viewBlocks } from './resultView'
import { chipsFor, defaultOpen, inlineValue, collapsedLine, shapeOf } from './ledger'

function result(partial: Partial<ExecutionResult>): ExecutionResult {
  return {
    status: 'ok',
    resultMode: 'all',
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    runId: 'run_test',
    source: { kind: 'user' },
    exitCode: 0,
    executionTime: 112,
    output: '',
    ...partial
  }
}
const request = (origin: { line: number; block: number | null }, duration: number) => ({
  id: 'r',
  timestamp: 't',
  method: 'GET' as const,
  url: 'http://x',
  requestHeaders: {},
  requestBody: null,
  statusCode: 200,
  responseHeaders: {},
  responseBody: null,
  duration,
  error: null,
  origin
})

describe('chipsFor', () => {
  it('counts and sums only what ran in that statement', () => {
    const r = result({
      sqlQueries: [
        { query: 'select 1', bindings: [], time: 5.46, origin: { line: 3, block: 2 } },
        { query: 'select 2', bindings: [], time: 0.28, origin: { line: 3, block: 2 } },
        { query: 'select 3', bindings: [], time: 1, origin: { line: 7, block: null } }
      ],
      httpRequests: [request({ line: 9, block: 3 }, 53)],
      blocks: [
        {
          kind: 'warning',
          level: 'Warning',
          message: 'm',
          line: 3,
          file: null,
          origin: { line: 3, block: 2 }
        }
      ]
    })
    expect(chipsFor(r, 2)).toEqual({
      queries: 2,
      queryMs: 5.74,
      requests: 0,
      requestMs: 0,
      warnings: 1
    })
    expect(chipsFor(r, 3)).toEqual({
      queries: 0,
      queryMs: 0,
      requests: 1,
      requestMs: 53,
      warnings: 0
    })
    expect(chipsFor(r, 1)).toEqual({
      queries: 0,
      queryMs: 0,
      requests: 0,
      requestMs: 0,
      warnings: 0
    })
  })
})

describe('defaultOpen and inlineValue', () => {
  const block = (value: unknown, text = 'x') =>
    viewBlocks(
      result({
        blocks: [
          { kind: 'expression', index: 1, label: '$x', line: 1, text, value: value as never }
        ]
      })
    )[0]

  it('keeps scalars, short strings, closures and enums minimised with the value inline', () => {
    expect(defaultOpen(block({ t: 'int', v: 1 }))).toBe(false)
    expect(inlineValue(block({ t: 'int', v: 1 }))).toBe('1')
    expect(defaultOpen(block({ t: 'string', v: 'Ada', len: 3 }))).toBe(false)
    expect(inlineValue(block({ t: 'string', v: 'Ada', len: 3 }))).toBe('"Ada"')
    expect(defaultOpen(block({ t: 'closure', sig: 'function ()', file: null, line: null }))).toBe(
      false
    )
    expect(defaultOpen(block({ t: 'enum', class: 'Suit', case: 'Hearts', value: 'H' }))).toBe(false)
    expect(defaultOpen(block({ t: 'null' }))).toBe(false)
  })
  it('opens containers, objects, models and long or multi-line strings', () => {
    expect(defaultOpen(block({ t: 'array', items: [], count: 0, list: true }))).toBe(true)
    expect(
      defaultOpen(block({ t: 'collection', class: 'C', id: 1, items: [], count: 3, model: null }))
    ).toBe(true)
    expect(defaultOpen(block({ t: 'object', class: 'X', id: 1, props: [], count: 0 }))).toBe(true)
    expect(defaultOpen(block({ t: 'string', v: 'a\nb', len: 3 }))).toBe(true)
    expect(defaultOpen(block({ t: 'string', v: 'x'.repeat(61), len: 61 }))).toBe(true)
  })
  it('falls back to the dump when there is no tree', () => {
    expect(defaultOpen(block(undefined, '3'))).toBe(false)
    expect(inlineValue(block(undefined, '3'))).toBe('3')
    expect(defaultOpen(block(undefined, 'array:2 [\n  0 => 1\n]'))).toBe(true)
    expect(inlineValue(block(undefined, 'array:2 [\n  0 => 1\n]'))).toBe('array:2 [')
  })
})

describe('collapsedLine', () => {
  it('names the last result with its value, a warning, or printed text', () => {
    expect(collapsedLine(null)).toBe('')
    expect(
      collapsedLine(
        result({
          blocks: [
            {
              kind: 'expression',
              index: 4,
              label: '$count',
              line: 5,
              text: '3',
              value: { t: 'int', v: 3 }
            }
          ]
        })
      )
    ).toBe('#4 $count → 3')
    expect(
      collapsedLine(
        result({
          blocks: [
            {
              kind: 'warning',
              level: 'Warning',
              message: 'Undefined array key "missing"',
              line: 5,
              file: null
            }
          ]
        })
      )
    ).toBe('! line 5 Undefined array key "missing"')
    expect(collapsedLine(result({ blocks: [{ kind: 'output', text: 'a\nb\nc' }] }))).toBe(
      'printed 3 lines'
    )
  })
})

describe('shapeOf', () => {
  it('squashes whitespace', () => {
    expect(shapeOf('select *\n  from "users"\n where 1')).toBe('select * from "users" where 1')
  })
})

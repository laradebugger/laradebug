import { describe, it, expect } from 'vitest'
import { summarizeRun } from '../runSummary'
import { createMockExecutionResult } from '../../__tests__/testUtils'

describe('summarizeRun', () => {
  it('lists results, printed output, warnings and queries for an ok run', () => {
    const text = summarizeRun(
      createMockExecutionResult({
        status: 'ok',
        executionTime: 142,
        blocks: [
          {
            kind: 'expression',
            index: 1,
            label: '$user = User::first()',
            line: 1,
            text: 'App\\Models\\User {#42}'
          },
          { kind: 'output', text: 'hello\n' },
          {
            kind: 'warning',
            level: 'Warning',
            message: 'Undefined array key "missing"',
            line: 2,
            file: null
          }
        ],
        sqlQueries: [{ query: 'select * from "users" limit 1', bindings: [], time: 1.2 }]
      })
    )

    expect(text).toBe(
      [
        'Status: ok (142 ms)',
        'Results:',
        '  #1 $user = User::first() → App\\Models\\User {#42}',
        'Printed output:',
        '  hello',
        'Warnings:',
        '  Warning (line 2): Undefined array key "missing"',
        'Queries (1):',
        '  select * from "users" limit 1'
      ].join('\n')
    )
  })

  it('describes an exception with its user frame first', () => {
    const text = summarizeRun(
      createMockExecutionResult({
        status: 'error',
        exception: {
          class: 'RuntimeException',
          message: 'Order 42 not found',
          line: 2,
          frames: [
            { file: 'your code', line: 2, isVendor: false, isUser: true },
            {
              file: 'vendor/laravel/framework/src/Foo.php',
              line: 10,
              isVendor: true,
              call: 'Foo::bar()'
            }
          ]
        }
      })
    )

    expect(text).toContain('Status: exception — RuntimeException: Order 42 not found (line 2)')
    expect(text).toContain('  your code:2')
    expect(text).toContain('  vendor/laravel/framework/src/Foo.php:10 Foo::bar()')
  })

  it('names parse errors, cancellation, timeouts and exit codes', () => {
    expect(
      summarizeRun(
        createMockExecutionResult({
          status: 'error',
          parseError: { message: 'unexpected token ")"', line: 1 }
        })
      )
    ).toContain('Status: parse error — unexpected token ")" (line 1)')
    expect(summarizeRun(createMockExecutionResult({ status: 'cancelled' }))).toBe(
      'Status: cancelled by the user'
    )
    expect(
      summarizeRun(createMockExecutionResult({ status: 'timeout', executionTime: 30000 }))
    ).toBe('Status: stopped after 30 s (timeout)')
    expect(
      summarizeRun(
        createMockExecutionResult({
          status: 'error',
          runId: 'run_test',
          source: { kind: 'user' },
          exitCode: 255,
          stderr: 'PHP Fatal error: boom'
        })
      )
    ).toBe('Status: PHP exited with code 255\nStderr:\n  PHP Fatal error: boom')
  })

  it('caps each section and the whole text', () => {
    const text = summarizeRun(
      createMockExecutionResult({
        status: 'ok',
        blocks: [{ kind: 'output', text: 'x'.repeat(5000) }],
        sqlQueries: Array.from({ length: 30 }, (_, i) => ({
          query: `select ${i}`,
          bindings: [],
          time: 1
        }))
      })
    )

    expect(text).toContain('… (truncated)')
    expect(text).toContain('Queries (30):')
    expect(text.split('\n').filter((l) => l.startsWith('  select ')).length).toBe(10)
    expect(text.length).toBeLessThanOrEqual(8 * 1024 + 20)
  })
})

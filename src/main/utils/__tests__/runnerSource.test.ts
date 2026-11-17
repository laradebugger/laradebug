import { describe, it, expect } from 'vitest'
import { buildRunnerSource, CodeTooLargeError, MAX_CODE_BYTES } from '../runnerSource'

const options = { mode: 'tinker' as const, captureSql: true, captureHttp: false }

describe('buildRunnerSource', () => {
  it('embeds the code and options as base64 and leaves no placeholder behind', () => {
    const source = buildRunnerSource('$x = 1;', options)

    expect(source).toContain(Buffer.from('$x = 1;').toString('base64'))
    expect(source).toContain(Buffer.from(JSON.stringify(options)).toString('base64'))
    expect(source).not.toContain('__LD_CODE__')
    expect(source).not.toContain('__LD_OPTIONS__')
    expect(source.startsWith('<?php')).toBe(false)
  })

  it('refuses code over the size limit before anything is spawned', () => {
    const code = 'x'.repeat(MAX_CODE_BYTES + 1)

    expect(() => buildRunnerSource(code, options)).toThrow(CodeTooLargeError)
    expect(() => buildRunnerSource(code, options)).toThrow(/100 KB/)
  })

  it('counts bytes, not characters', () => {
    const code = 'é'.repeat(MAX_CODE_BYTES / 2 + 1) // 2 bytes each

    expect(() => buildRunnerSource(code, options)).toThrow(CodeTooLargeError)
  })

  it('embeds the value limits in the options', () => {
    const source = buildRunnerSource('1;', {
      mode: 'tinker',
      captureSql: false,
      captureHttp: false,
      valueLimits: { maxItems: 50, maxString: 2000, maxDepth: 3 }
    })
    // the last line is LaradebugRunner::main('<code b64>', '<options b64>')
    const b64 = source
      .trim()
      .split('\n')
      .pop()!
      .match(/'([A-Za-z0-9+/=]*)'\)/)![1]
    expect(JSON.parse(Buffer.from(b64, 'base64').toString('utf8')).valueLimits).toEqual({
      maxItems: 50,
      maxString: 2000,
      maxDepth: 3
    })
  })
})

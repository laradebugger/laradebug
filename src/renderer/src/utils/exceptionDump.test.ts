import { describe, it, expect } from 'vitest'
import { parseExceptionDump, firstAppFrame } from './exceptionDump'

// A trimmed copy of the real cleaned content laradebug produces for a logged exception.
const RAY_LOGGED = {
  value: 'Unknown named parameter $column',
  context: [
    'array:1 [',
    '  "exception" => Error {#6552',
    '    #message: "Unknown named parameter $column"',
    '    #code: 0',
    '    #file: "/Users/rob/Sites/deployer/vendor/laravel/framework/src/Illuminate/Support/Traits/ForwardsCalls.php"',
    '    #line: 23',
    'trace: {',
    '      /Users/rob/Sites/deployer/vendor/laravel/framework/src/Illuminate/Support/Traits/ForwardsCalls.php:23 {',
    '        Illuminate\\Database\\Eloquent\\Builder->forwardCallTo($object, $method, $parameters) …',
    '        › return $object->{$method}(...$parameters);',
    '      }',
    '      /Users/rob/Sites/deployer/app/Jobs/CheckProvisioningTimeout.php:27 {',
    '        App\\Jobs\\CheckProvisioningTimeout->handle(): void …',
    "        › ->whereNotNull(column: 'timeout_at')",
    '      }',
    '    }',
    '  }',
    ']'
  ].join('\n')
}

describe('parseExceptionDump — detection', () => {
  it('extracts class and message from a logged Ray exception', () => {
    const exc = parseExceptionDump(RAY_LOGGED)
    expect(exc).not.toBeNull()
    expect(exc!.class).toBe('Error')
    expect(exc!.message).toBe('Unknown named parameter $column')
    expect(exc!.file).toContain('ForwardsCalls.php')
    expect(exc!.line).toBe(23)
  })

  it('returns null for non-exception content', () => {
    expect(parseExceptionDump({ value: 'just a log line' })).toBeNull()
    expect(parseExceptionDump('array:2 [ "a" => 1 "b" => 2 ]')).toBeNull()
    expect(parseExceptionDump(42)).toBeNull()
  })
})

describe('parseExceptionDump — frames', () => {
  it('parses frames with vendor classification, call and snippet', () => {
    const exc = parseExceptionDump(RAY_LOGGED)!
    expect(exc.frames.length).toBe(2)

    expect(exc.frames[0].file).toContain('ForwardsCalls.php')
    expect(exc.frames[0].line).toBe(23)
    expect(exc.frames[0].isVendor).toBe(true)
    expect(exc.frames[0].call).toBe(
      'Illuminate\\Database\\Eloquent\\Builder->forwardCallTo($object, $method, $parameters)'
    )
    expect(exc.frames[0].snippet).toContain('return $object->{$method}(...$parameters);')

    expect(exc.frames[1].file).toContain('app/Jobs/CheckProvisioningTimeout.php')
    expect(exc.frames[1].isVendor).toBe(false)
  })

  it('firstAppFrame returns the first non-vendor frame', () => {
    const exc = parseExceptionDump(RAY_LOGGED)!
    const app = firstAppFrame(exc)
    expect(app?.file).toContain('CheckProvisioningTimeout.php')
    expect(app?.line).toBe(27)
  })
})

describe('parseExceptionDump — LaraDumps', () => {
  // Cleaned form of LaraDumps' real Symfony sf-dump of `ds(new RuntimeException(...))`
  // (a bare throwable; a direct ds() dump has no trace section).
  const LARADUMPS_EXCEPTION = [
    'RuntimeException {#2',
    '  #message: "Unknown named parameter $column"',
    '  #code: 0',
    '  #file: "/app/Foo.php"',
    '  #line: 3',
    '}'
  ].join('\n')

  it('parses a LaraDumps direct dump exception (class + message, no frames)', () => {
    const exc = parseExceptionDump(LARADUMPS_EXCEPTION)
    expect(exc).not.toBeNull()
    expect(exc!.class).toBe('RuntimeException')
    expect(exc!.message).toBe('Unknown named parameter $column')
    expect(exc!.frames).toEqual([])
  })
})

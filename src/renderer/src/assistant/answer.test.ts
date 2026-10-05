import { describe, it, expect } from 'vitest'
import { splitAnswer, normalizeCode, shortModel } from './answer'

describe('splitAnswer', () => {
  it('keeps text and fenced code in order, with language and file', () => {
    const s = splitAnswer(
      'Intro\n\n```php:app/Models/User.php\n$a = 1;\n```\n\nThen\n\n```sql\nselect 1\n```\n'
    )
    expect(s).toEqual([
      { kind: 'text', markdown: 'Intro' },
      { kind: 'code', code: '$a = 1;', language: 'php', file: 'app/Models/User.php', open: true },
      { kind: 'text', markdown: 'Then' },
      { kind: 'code', code: 'select 1', language: 'sql', file: null, open: true }
    ])
  })

  it('marks a fence that has not closed as not open and keeps what streamed so far', () => {
    const s = splitAnswer('Try:\n```php\n$x = User::first();\n$x->')
    expect(s[1]).toEqual({
      kind: 'code',
      code: '$x = User::first();\n$x->',
      language: 'php',
      file: null,
      open: false
    })
  })

  it('defaults the language to plaintext, accepts longer fences, and ignores indented backticks', () => {
    expect(splitAnswer('````\nraw\n````')[0]).toMatchObject({
      language: 'plaintext',
      code: 'raw',
      open: true
    })
    expect(splitAnswer('a\n    ```not a fence\nb')).toEqual([
      { kind: 'text', markdown: 'a\n    ```not a fence\nb' }
    ])
  })

  it('splits a fence indented inside a list item, a tilde fence, and lower-cases the language', () => {
    const s = splitAnswer('1. Count:\n\n   ```PHP\n   User::count();\n   ```\n\n2. Done')
    expect(s[1]).toEqual({
      kind: 'code',
      code: 'User::count();',
      language: 'php',
      file: null,
      open: true
    })
    expect(s[2]).toEqual({ kind: 'text', markdown: '2. Done' })
    expect(splitAnswer('~~~sql\nselect 1\n~~~')[0]).toMatchObject({
      language: 'sql',
      code: 'select 1',
      open: true
    })
  })

  it('returns one text segment for plain text and nothing for an empty answer', () => {
    expect(splitAnswer('hello')).toEqual([{ kind: 'text', markdown: 'hello' }])
    expect(splitAnswer('')).toEqual([])
  })
})

describe('normalizeCode', () => {
  it('collapses whitespace so a block matches the run of its code', () => {
    expect(normalizeCode('  User::first()\n  ->get();  ')).toBe('User::first() ->get();')
  })
})

describe('shortModel', () => {
  it('names the Claude family and leaves other ids alone', () => {
    expect(shortModel('claude-sonnet-4-5-20250929')).toBe('sonnet')
    expect(shortModel('claude-opus-4-1')).toBe('opus')
    expect(shortModel('haiku')).toBe('haiku')
    expect(shortModel('gpt-4o-mini')).toBe('gpt-4o-mini')
    expect(shortModel('')).toBe('')
  })
})

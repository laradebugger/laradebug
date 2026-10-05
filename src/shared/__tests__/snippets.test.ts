import { describe, it, expect } from 'vitest'
import {
  slugify,
  nameFromSlug,
  isSlug,
  stripOpenTag,
  fieldCount,
  withDefaults,
  toMonacoSnippet,
  nextFieldNumber,
  firstLine
} from '../snippets'

describe('slugs and names', () => {
  it('slugifies', () => {
    expect(slugify('Failed deployments')).toBe('failed-deployments')
    expect(slugify('  Ünïcode & (EU) !! ')).toBe('n-code-eu')
    expect(slugify('***')).toBe('')
    expect(slugify('a'.repeat(100))).toHaveLength(80)
    expect(isSlug(slugify('ab-'.repeat(40)))).toBe(true)
  })

  it('names from slugs', () => {
    expect(nameFromSlug('failed-deployments')).toBe('Failed deployments')
    expect(nameFromSlug('deployments')).toBe('Deployments')
  })

  it('isSlug refuses paths', () => {
    for (const bad of ['', '..', 'a/b', '/abs', 'A', 'a b', '-a', 'a-', 'x'.repeat(81)]) {
      expect(isSlug(bad)).toBe(false)
    }
    expect(isSlug('failed-deployments-2')).toBe(true)
    expect(isSlug('x')).toBe(true)
  })
})

describe('code', () => {
  it('strips a leading <?php line', () => {
    expect(stripOpenTag('<?php\n\nUser::count();')).toBe('User::count();')
    expect(stripOpenTag('User::count();')).toBe('User::count();')
  })

  it('first non-empty line, without the open tag', () => {
    expect(firstLine('<?php\n\n  // hi\nx();')).toBe('// hi')
  })

  it('counts distinct numbered fields', () => {
    expect(fieldCount("where('s', ${1:'failed'})->sub${2:Week}() and ${1} and ${3}")).toBe(3)
    expect(fieldCount('$user->name')).toBe(0)
  })

  it('fills defaults', () => {
    expect(withDefaults("where('s', ${1:'failed'})->sub${2:Week}()${3};")).toBe(
      "where('s', 'failed')->subWeek();"
    )
  })

  it('leaves PHP variables alone', () => {
    const php = '$user = User::first(); echo "${name} {$user->id}"; $$x; $_GET;'
    expect(withDefaults(php)).toBe(php)
    expect(toMonacoSnippet(php)).toBe(php.replace(/\$/g, '\\$'))
    expect(fieldCount(php)).toBe(0)
  })

  it('keeps numbered fields for Monaco and escapes the rest', () => {
    expect(toMonacoSnippet('$q->where(${1:x})')).toBe('\\$q->where(${1:x})')
    expect(toMonacoSnippet('a } b')).toBe('a } b')
  })

  it('keeps backslashes and an escaped dollar for Monaco', () => {
    expect(toMonacoSnippet('App\\Models\\User::first()')).toBe('App\\\\Models\\\\User::first()')
    expect(toMonacoSnippet('a $1 b')).toBe('a \\$1 b')
  })

  it('a bare $1 is plain PHP, never a field', () => {
    const php = "preg_replace('/(a)/', '$1', $s); echo \"Total: $10\";"
    expect(fieldCount(php)).toBe(0)
    expect(withDefaults(php)).toBe(php)
    expect(toMonacoSnippet(php)).toBe(php.replace(/\$/g, '\\$'))
  })

  it('a default keeps PHP variables, backslashes and an escaped brace', () => {
    expect(withDefaults('${1:$user->id}')).toBe('$user->id')
    expect(withDefaults('${1:App\\Models\\User}')).toBe('App\\Models\\User')
    expect(withDefaults('${1:fn() => [\\}]}')).toBe('fn() => [}]')
    // Monaco reads $ and \ in a default as syntax: they go in escaped
    expect(toMonacoSnippet('${1:$user->id}')).toBe('${1:\\$user->id}')
    expect(toMonacoSnippet('${1:App\\Models}')).toBe('${1:App\\\\Models}')
    expect(toMonacoSnippet('${1:a\\}b}')).toBe('${1:a\\}b}')
  })

  it('an escaped dollar in PHP stays as written', () => {
    expect(toMonacoSnippet('echo "\\$name";')).toBe('echo "\\\\\\$name";')
    expect(withDefaults('echo "\\$name";')).toBe('echo "\\$name";')
  })

  it('numbers the next field', () => {
    expect(nextFieldNumber('${1:a} ${3:b}')).toBe(4)
    expect(nextFieldNumber('$x')).toBe(1)
  })
})

import { describe, it, expect } from 'vitest'
import {
  sniffBodyFormat,
  tryParseDataOnly,
  hasPhpObjectRefs,
  tryParsePhpArray
} from './bodySniffer'

describe('sniffBodyFormat', () => {
  it('returns text for empty string', () => {
    expect(sniffBodyFormat('')).toBe('text')
    expect(sniffBodyFormat('   \n\t ')).toBe('text')
  })

  it('detects JSON objects', () => {
    expect(sniffBodyFormat('{"foo":"bar"}')).toBe('json')
    expect(sniffBodyFormat('  { "a": 1, "b": [1,2] }  ')).toBe('json')
  })

  it('detects JSON arrays', () => {
    expect(sniffBodyFormat('[1,2,3]')).toBe('json')
    expect(sniffBodyFormat('[{"id":1},{"id":2}]')).toBe('json')
  })

  it('rejects JSON primitives (never classifies as json)', () => {
    expect(sniffBodyFormat('"hello"')).toBe('text')
    expect(sniffBodyFormat('42')).toBe('text')
    expect(sniffBodyFormat('true')).toBe('text')
    expect(sniffBodyFormat('null')).toBe('text')
  })

  it('rejects malformed JSON', () => {
    expect(sniffBodyFormat('{not valid}')).toBe('text')
    expect(sniffBodyFormat('[1,2,')).toBe('text')
  })

  it('detects XML declarations', () => {
    expect(sniffBodyFormat('<?xml version="1.0"?><root><a/></root>')).toBe('xml')
  })

  it('detects HTML documents', () => {
    expect(sniffBodyFormat('<!DOCTYPE html><html><body>hi</body></html>')).toBe('html')
    expect(sniffBodyFormat('<html lang="en"><body></body></html>')).toBe('html')
  })

  it('detects HTML fragments with common tags', () => {
    expect(sniffBodyFormat('<div class="x">hello</div>')).toBe('html')
    expect(sniffBodyFormat('<p>text</p>')).toBe('html')
  })

  it('detects XML when tags are non-HTML', () => {
    expect(sniffBodyFormat('<user><id>1</id></user>')).toBe('xml')
  })

  it('does not misclassify single open tag as XML/HTML', () => {
    expect(sniffBodyFormat('<not-closed')).toBe('text')
    expect(sniffBodyFormat('<div>')).toBe('text')
  })

  it('returns text for plain strings', () => {
    expect(sniffBodyFormat('just some text')).toBe('text')
    expect(sniffBodyFormat('error: not found')).toBe('text')
  })
})

describe('hasPhpObjectRefs', () => {
  it('detects Laravel dumper object refs', () => {
    expect(hasPhpObjectRefs('App\\Models\\User {#123 +name: "bob"}')).toBe(true)
    expect(hasPhpObjectRefs('Illuminate\\Support\\Collection {#456')).toBe(true)
  })

  it('detects numbered object refs', () => {
    expect(hasPhpObjectRefs('#42 App\\Models\\User')).toBe(true)
  })

  it('detects PHP resources', () => {
    expect(hasPhpObjectRefs('resource(5) of type (stream)')).toBe(true)
  })

  it('returns false for pure data arrays', () => {
    expect(hasPhpObjectRefs('array:3 [\n  "a" => 1,\n  "b" => 2\n]')).toBe(false)
    expect(hasPhpObjectRefs('[1, 2, 3]')).toBe(false)
  })
})

describe('tryParseDataOnly', () => {
  it('returns null for empty input', () => {
    expect(tryParseDataOnly('')).toBeNull()
    expect(tryParseDataOnly('   ')).toBeNull()
  })

  it('parses raw JSON objects', () => {
    expect(tryParseDataOnly('{"foo":"bar","n":1}')).toEqual({ foo: 'bar', n: 1 })
  })

  it('parses raw JSON arrays', () => {
    expect(tryParseDataOnly('[1,2,3]')).toEqual([1, 2, 3])
  })

  it('rejects JSON primitives', () => {
    expect(tryParseDataOnly('"hello"')).toBeNull()
    expect(tryParseDataOnly('42')).toBeNull()
    expect(tryParseDataOnly('true')).toBeNull()
  })

  it('rejects dumps containing object refs', () => {
    const input = 'array:1 [\n  0 => App\\Models\\User {#123\n    +name: "bob"\n  }\n]'
    expect(tryParseDataOnly(input)).toBeNull()
  })

  it('parses simple PHP array dumps (Laravel dumper, newline-separated)', () => {
    const input = 'array:2 [▼\n  "name" => "alice"\n  "age" => 30\n]'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ name: 'alice', age: 30 })
  })

  it('parses PHP array dumps with nested arrays', () => {
    const input = 'array:1 [\n  "items" => array:3 [\n    0 => 1\n    1 => 2\n    2 => 3\n  ]\n]'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ items: [1, 2, 3] })
  })

  it('parses indexed PHP arrays as JS arrays', () => {
    const input = 'array:3 [\n  0 => "a"\n  1 => "b"\n  2 => "c"\n]'
    const result = tryParseDataOnly(input)
    expect(result).toEqual(['a', 'b', 'c'])
  })

  it('parses PHP dumps with caret prefix', () => {
    const input = '^ array:1 [\n  "key" => "value"\n]'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ key: 'value' })
  })

  it('parses PHP dumps with true/false/null values', () => {
    const input = 'array:3 [\n  "a" => true\n  "b" => false\n  "c" => null\n]'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ a: true, b: false, c: null })
  })

  it('unwraps Laravel dumper single-line string containing JSON', () => {
    const input = '^ "{\\"foo\\":\\"bar\\"}"'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ foo: 'bar' })
  })

  it('unwraps Laravel dumper triple-quoted string containing JSON', () => {
    const input = '"""\n  {"foo":"bar","n":[1,2]}\n"""'
    const result = tryParseDataOnly(input)
    expect(result).toEqual({ foo: 'bar', n: [1, 2] })
  })

  it('returns null for unparseable garbage', () => {
    expect(tryParseDataOnly('totally not parseable }}}[[[')).toBeNull()
  })
})

describe('tryParsePhpArray (legacy export)', () => {
  it('converts PHP fat-arrow syntax to JSON', () => {
    const input = 'array:2 [\n  "a" => 1\n  "b" => 2\n]'
    expect(tryParsePhpArray(input)).toEqual({ a: 1, b: 2 })
  })
})

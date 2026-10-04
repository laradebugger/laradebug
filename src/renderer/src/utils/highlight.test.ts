import { describe, it, expect } from 'vitest'
import { detectBlockFormat, highlightBlock, escapeHtml } from './highlight'

describe('highlight', () => {
  it('detects dump, json and xml', () => {
    expect(detectBlockFormat('App\\Models\\User {#42\n  id: 1\n}')).toBe('php-dump')
    expect(detectBlockFormat('{"a": 1}')).toBe('json')
    expect(detectBlockFormat('<?xml version="1.0"?><a/>')).toBe('xml')
  })
  it('escapes before it colours', () => {
    expect(escapeHtml('<b>&')).toBe('&lt;b&gt;&amp;')
    expect(highlightBlock('<script>', 'plain')).toBe('&lt;script&gt;')
  })
  it('colours a dump class name and a json key', () => {
    expect(highlightBlock('App\\Models\\User {#42', 'php-dump')).toContain('text-cyan-400')
    expect(highlightBlock('{"a": 1}', 'json')).toContain('text-amber-400')
  })
})

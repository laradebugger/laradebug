import { describe, it, expect } from 'vitest'
import { detectBlockFormat, highlightBlock, escapeHtml, markMatches } from './highlight'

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
    expect(highlightBlock('{"a": 1}', 'json')).toContain('text-orange-400')
  })
  it('colours json keys orange, strings green and numbers amber — all three in one object', () => {
    const html = highlightBlock('{"name": "Leanne", "id": 1}', 'json')
    expect(html).toContain('<span class="text-orange-400">&quot;name&quot;</span>')
    expect(html).toContain('<span class="text-emerald-400">&quot;Leanne&quot;</span>')
    expect(html).toContain('<span class="text-amber-400">1</span>')
  })
})

describe('markMatches', () => {
  it('marks the matches inside the text of highlighted html and keeps the spans', () => {
    const html = highlightBlock('{"name": "Leanne"}', 'json')
    const { html: marked, count } = markMatches(html, 'e')
    expect(count).toBe(3)
    expect(marked).toContain('<span class="text-orange-400">"nam<mark>e</mark>"</span>')
    expect(marked).toContain(
      '<span class="text-emerald-400">"L<mark>e</mark>ann<mark>e</mark>"</span>'
    )
  })
  it('never matches the markup, matches case-insensitively, and leaves the html alone without a query', () => {
    const html =
      '<span class="text-orange-400">&quot;id&quot;</span>: <span class="text-amber-400">1</span>'
    expect(markMatches(html, 'span').count).toBe(0)
    expect(markMatches(html, 'class').count).toBe(0)
    expect(markMatches(html, 'ID').count).toBe(1)
    expect(markMatches(html, '')).toEqual({ html, count: 0 })
  })
})

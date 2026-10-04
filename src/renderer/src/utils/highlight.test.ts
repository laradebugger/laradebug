import { describe, it, expect } from 'vitest'
import {
  detectBlockFormat,
  highlightBlock,
  highlightPhp,
  escapeHtml,
  markMatches
} from './highlight'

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
  it('keeps array:N as one blue token and the spacing before a number', () => {
    const html = highlightBlock('array:2 [\n  "id" => 1\n  "n": 1.5\n]', 'php-dump')
    expect(html).toContain('<span class="text-blue-400">array:2</span> [')
    expect(html).toContain(': <span class="text-orange-400">1.5</span>')
    expect(html).toContain('=&gt;</span> <span class="text-orange-400">1</span>')
    expect(html).not.toContain('array: ')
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

describe('highlightPhp', () => {
  it('colours a var_export: keys, strings, numbers, constants, array and the arrows', () => {
    const html = highlightPhp(
      "array (\n  'name' => 'O\\'Brien',\n  0 => 1.5,\n  'ok' => true,\n  'x' => NULL,\n)"
    )
    expect(html).toContain(`<span class="text-amber-400">'name'</span>`)
    expect(html).toContain(`<span class="text-emerald-400">'O\\'Brien'</span>`)
    expect(html).toContain('<span class="text-orange-400">1.5</span>')
    expect(html).toContain('<span class="text-red-400">true</span>')
    expect(html).toContain('<span class="text-red-400">NULL</span>')
    expect(html).toContain('<span class="text-blue-400">array</span> (')
    expect(html).toContain('<span class="text-zinc-500">=&gt;</span>')
  })
  it('colours a __set_state class and escapes html inside strings', () => {
    const html = highlightPhp("\\App\\Models\\User::__set_state(array(\n  'bio' => '<b>',\n))")
    expect(html).toContain('<span class="text-cyan-400">\\App\\Models\\User</span>')
    expect(html).toContain('&lt;b&gt;')
    expect(html).not.toContain('<b>')
  })
  it('falls back to the dump and json highlighters for other text', () => {
    expect(highlightPhp('App\\Models\\User {#42')).toContain('text-cyan-400')
    expect(highlightPhp('{"a": 1}')).toContain('<span class="text-orange-400">&quot;a&quot;</span>')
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

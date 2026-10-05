import { describe, it, expect } from 'vitest'
import { renderMarkdown, highlightCode } from './markdown'

describe('renderMarkdown', () => {
  it('renders markdown to sanitized html with inline code and links kept', () => {
    const html = renderMarkdown('Use `User::first()` — see [docs](https://laravel.com)')
    expect(html).toContain('<code>User::first()</code>')
    expect(html).toContain('href="https://laravel.com"')
  })

  // One forbidden element per case: happy-dom's NodeIterator skips the node after a removed one
  it.each([
    ['a script', 'hi <script>x()</script>', '<script'],
    ['a button', 'hi <button>no</button>', '<button']
  ])('drops %s the model wrote', (_name, md, tag) => {
    expect(renderMarkdown(md)).not.toContain(tag)
  })
})

describe('highlightCode', () => {
  it('highlights php and falls back to escaped text for an unknown language', () => {
    expect(highlightCode('$a = 1;', 'php')).toContain('hljs-variable')
    expect(highlightCode('<b>', 'nope')).toBe('&lt;b&gt;')
  })
})

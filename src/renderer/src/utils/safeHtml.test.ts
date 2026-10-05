import { describe, it, expect } from 'vitest'
import { sanitizeHtml } from './safeHtml'

describe('sanitizeHtml', () => {
  it('keeps ordinary formatting and highlighted code', () => {
    const html =
      '<p>Use <strong>where</strong>:</p><pre><code class="hljs language-php"><span class="hljs-variable">$user</span></code></pre>'

    expect(sanitizeHtml(html)).toBe(html)
  })

  it('removes script tags', () => {
    const clean = sanitizeHtml('<p>hi</p><script>window.electronAPI.executeCode()</script>')

    expect(clean).toBe('<p>hi</p>')
  })

  // One element per case: happy-dom's NodeIterator skips the node that follows
  // a removed one, which a real browser does not do.
  it.each([
    ['a frame', '<iframe srcdoc="<script>1</script>"></iframe>'],
    ['a meta refresh', '<meta http-equiv="refresh" content="0;url=https://evil.example">'],
    ['a form', '<form action="https://evil.example"></form>'],
    ['an input', '<input name="key">'],
    ['a style block', '<style>body { display: none }</style>'],
    ['a base tag', '<base href="https://evil.example/">']
  ])('removes %s', (_name, html) => {
    expect(sanitizeHtml(`${html}<p>ok</p>`)).toBe('<p>ok</p>')
  })

  it('removes inline event handlers', () => {
    const clean = sanitizeHtml('<img src="x" onerror="alert(1)"><p onclick="alert(2)">text</p>')

    expect(clean).not.toMatch(/onerror|onclick/i)
    expect(clean).toContain('text')
  })

  it('opens web links outside the app window', () => {
    const clean = sanitizeHtml('<a href="https://laravel.com/docs">docs</a>')

    expect(clean).toContain('href="https://laravel.com/docs"')
    expect(clean).toContain('target="_blank"')
    expect(clean).toContain('rel="noopener noreferrer"')
  })

  it('drops link targets that are not web or mail addresses', () => {
    const clean = sanitizeHtml(
      '<a href="javascript:alert(1)">a</a><a href="file:///etc/hosts">b</a><a href="/relative">c</a>'
    )

    expect(clean).not.toMatch(/href=/i)
    expect(clean).toContain('a')
  })
  it("drops data attributes, so nothing the model writes can pose as one of the app's own chips", () => {
    const clean = sanitizeHtml('<span class="ref-chip" data-ref="file:../x">a</span>')

    expect(clean).toBe('<span class="ref-chip">a</span>')
  })
})

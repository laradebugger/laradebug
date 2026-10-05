import { describe, it, expect } from 'vitest'
import type { ExecutionResult } from '@shared/types'
import { parseReferences, parseRef, scopeFor, type ReferenceScope } from './references'

const scope: ReferenceScope = {
  queries: 2,
  requests: 1,
  blocks: [1, 2, 4],
  lines: 6,
  hasFile: (p) => p === 'app/Models/User.php'
}

describe('parseReferences', () => {
  it('turns every resolvable token into a chip button and leaves the rest as text', () => {
    const html = parseReferences(
      '<p>See [query 1], [request 1], [#2], [line 5] and [file app/Models/User.php]; not [query 7], [#3], [line 40], [request 2], [file ../x], [query 0].</p>',
      scope
    )
    const chips = [...html.matchAll(/data-ref="([^"]+)"/g)].map((m) => m[1])
    expect(chips).toEqual(['query:1', 'request:1', 'block:2', 'line:5', 'file:app/Models/User.php'])
    expect(html).toContain(
      '<button type="button" class="ref-chip" data-ref="query:1">query 1</button>'
    )
    expect(html).toContain('<button type="button" class="ref-chip" data-ref="block:2">#2</button>')
    expect(html).toContain(
      'not [query 7], [#3], [line 40], [request 2], [file ../x], [query 0].</p>'
    )
  })

  it('never touches a token inside code, pre or a link', () => {
    const html = parseReferences(
      '<p><code>[query 1]</code> <a href="https://x">[#2]</a></p><pre>[line 5]</pre>',
      scope
    )
    expect(html).not.toContain('data-ref')
  })

  it('escapes the label it writes and keeps the ref intact through the DOM', () => {
    const html = parseReferences('<p>[file a&lt;b]</p>', { ...scope, hasFile: () => true })
    expect(html).toContain('>a&lt;b</button>')
    const tpl = document.createElement('template')
    tpl.innerHTML = html
    const button = tpl.content.querySelector('button')!
    expect(button.dataset.ref).toBe('file:a<b')
    expect(button.textContent).toBe('a<b')
  })

  it('leaves html without tokens exactly as it came', () => {
    const html = '<p>Nothing to <strong>see</strong></p>'
    expect(parseReferences(html, scope)).toBe(html)
  })
})

describe('parseRef', () => {
  it('parses a ref back', () => {
    expect(parseRef('query:1')).toEqual({ kind: 'query', n: 1 })
    expect(parseRef('block:4')).toEqual({ kind: 'block', n: 4 })
    expect(parseRef('file:app/X.php')).toEqual({ kind: 'file', path: 'app/X.php' })
    expect(parseRef('nope')).toBeNull()
    expect(parseRef('file:')).toBeNull()
  })
})

describe('scopeFor', () => {
  const result: ExecutionResult = {
    status: 'ok',
    resultMode: 'all',
    exception: null,
    parseError: null,
    notices: [],
    stderr: '',
    runId: 'run_test',
    source: { kind: 'user' },
    exitCode: 0,
    executionTime: 1,
    output: '',
    httpRequests: [{ id: 'r', method: 'GET', url: 'https://x' } as never],
    blocks: [
      { kind: 'expression', index: 1, label: 'a', line: 1, text: '1' },
      { kind: 'warning', level: 'Warning', message: 'm', line: 2, file: null },
      { kind: 'expression', index: 2, label: 'b', line: 3, text: '2' }
    ],
    sqlQueries: [
      { query: 'select 1', bindings: [], time: 1 },
      { query: 'select 2', bindings: [], time: 1 }
    ]
  }

  it('builds the scope from the ledger run and the code', () => {
    const s = scopeFor(result, 'a\nb\nc', () => true)
    expect(s).toMatchObject({ queries: 2, requests: 1, blocks: [1, 2], lines: 3 })
    expect(s.hasFile('x')).toBe(true)
    expect(scopeFor(null, '', () => true)).toMatchObject({
      queries: 0,
      requests: 0,
      blocks: [],
      lines: 0
    })
  })
})

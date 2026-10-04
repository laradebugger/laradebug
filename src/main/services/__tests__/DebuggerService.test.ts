import { describe, it, expect, beforeEach, vi } from 'vitest'

// LoggerService has import-time side effects we don't need in unit tests
vi.mock('../LoggerService', () => ({
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { DebuggerService } from '../DebuggerService'
import type { DebuggerEvent } from '../../../shared/types'

// A representative Symfony VarDumper payload: <script>/<style> wrappers around a
// <pre class=sf-dump> body. This is what arrives nested in an exception's `context`.
const SF_DUMP_HTML =
  '<script>Sfdump=window.Sfdump||(function(){})(document);</script>' +
  '<style>pre.sf-dump{background:#18171B}</style>' +
  '<pre class=sf-dump id=sf-dump-1 data-indent-pad="  "><span class=sf-dump-note>array:1</span> [<samp data-depth=1>' +
  '"<span class=sf-dump-key>exception</span>" => <span class=sf-dump-note>Error</span> {' +
  '#<span class=sf-dump-protected>message</span>: "<span class=sf-dump-str>Unknown named parameter $column</span>"' +
  '</samp>]</pre><script>Sfdump("sf-dump-1")</script>'

describe('DebuggerService', () => {
  let service: DebuggerService

  beforeEach(() => {
    service = new DebuggerService()
  })

  // Helpers to reach the parsing logic that the HTTP ingest path relies on.
  const parse = (value: unknown): unknown =>
    (service as unknown as { parseVarDumperHtml(v: unknown): unknown }).parseVarDumperHtml(value)

  describe('parseVarDumperHtml', () => {
    it('cleans a bare sf-dump HTML string into readable text', () => {
      const result = parse(SF_DUMP_HTML) as string
      expect(typeof result).toBe('string')
      expect(result).toContain('Unknown named parameter $column')
      expect(result).toContain('array:1')
      expect(result).not.toContain('sf-dump')
      expect(result).not.toContain('<script')
      expect(result).not.toContain('<pre')
    })

    it('recurses into object properties so a nested `context` dump is cleaned', () => {
      const result = parse({
        value: 'Unknown named parameter $column',
        context: SF_DUMP_HTML
      }) as { value: string; context: string }

      // value (a plain string) is preserved untouched
      expect(result.value).toBe('Unknown named parameter $column')
      // context is cleaned, not left as a raw HTML/script/style blob
      expect(result.context).toContain('Unknown named parameter $column')
      expect(result.context).not.toContain('sf-dump')
      expect(result.context).not.toContain('<script')
      expect(result.context).not.toContain('<style')
      expect(result.context).not.toContain('<pre')
    })

    it('keeps dump lines separate (does not merge spans across a newline)', () => {
      const html =
        '<pre class=sf-dump id=sf-dump-2 data-indent-pad="  ">' +
        '#<span class=sf-dump-protected>line</span>: <span class=sf-dump-num>23</span>\n' +
        '    <span class=sf-dump-meta>trace</span>: {<samp data-depth=1>\n' +
        '      Builder-&gt;forwardCallTo($object)\n' +
        '    </samp>}</pre>'
      const result = parse(html) as string
      expect(result).not.toContain('23trace')
      expect(result).toMatch(/23\s*\n\s*trace/)
    })

    it('decodes numeric HTML entities (e.g. &#8230; and &#8250;)', () => {
      const html =
        '<pre class=sf-dump id=sf-dump-3>' +
        '<span class=sf-dump-meta>Builder</span> &#8230;\n&#8250; return $x;</pre>'
      const result = parse(html) as string
      expect(result).not.toContain('&#8230;')
      expect(result).not.toContain('&#8250;')
      expect(result).toContain('…') // …
      expect(result).toContain('›') // ›
    })

    it('leaves plain (non-HTML) object properties unchanged', () => {
      const result = parse({ value: 'hello world', count: 3, nested: { a: 'b' } }) as Record<
        string,
        unknown
      >
      expect(result).toEqual({ value: 'hello world', count: 3, nested: { a: 'b' } })
    })
  })

  describe('processDebuggerPayload', () => {
    it('emits a rayEvent whose nested context dump is cleaned', () => {
      const events: DebuggerEvent[] = []
      service.on('rayEvent', (e: DebuggerEvent) => events.push(e))

      // Unknown payload type → falls through to the default ingest branch,
      // which passes the whole { value, context } content through cleaning.
      ;(service as unknown as { processDebuggerPayload(p: unknown): void }).processDebuggerPayload({
        uuid: 'test-uuid',
        payloads: [
          {
            type: 'executed_query_or_similar_unknown_type',
            content: { value: 'Unknown named parameter $column', context: SF_DUMP_HTML },
            origin: { file: '/app/Exceptions/Handler.php', line_number: 365 }
          }
        ]
      })

      expect(events).toHaveLength(1)
      const content = events[0].content as { value: string; context: string }
      expect(content.value).toBe('Unknown named parameter $column')
      expect(content.context).toContain('Unknown named parameter $column')
      expect(content.context).not.toContain('sf-dump')
      expect(content.context).not.toContain('<script')
    })
  })

  describe('LaraDumps dump — sf-dump cleaning', () => {
    it('cleans the sf-dump in a LaraDumps dump payload', () => {
      const events: DebuggerEvent[] = []
      service.on('rayEvent', (e: DebuggerEvent) => events.push(e))
      ;(service as unknown as { processDebuggerPayload(p: unknown): void }).processDebuggerPayload({
        id: 'ld-1',
        type: 'dump',
        dump: {
          dump: '<pre class=sf-dump id=sf-dump-1>RuntimeException {#2 #message: "boom" #code: 0}</pre>',
          original_content: {},
          variable_type: 'object'
        }
      })
      const content = events[0].content as string
      expect(typeof content).toBe('string')
      expect(content).toContain('RuntimeException')
      expect(content).toContain('boom')
      expect(content).not.toContain('sf-dump')
      expect(content).not.toContain('<pre')
    })
  })

  it('reports the ports it bound and none when stopped', async () => {
    expect(service.ports()).toEqual([])
    const port = 23000 + Math.floor(Math.random() * 1000)
    const result = await service.startServer(port)
    expect(result.success).toBe(true)
    expect(service.ports()).toContain(port)
    await service.stopServer()
    expect(service.ports()).toEqual([])
  })
})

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

  describe('normalised events (payloads captured from the scratch project)', () => {
    const ingest = (payload: unknown): DebuggerEvent[] => {
      const events: DebuggerEvent[] = []
      service.on('rayEvent', (e: DebuggerEvent) => events.push(e))
      ;(service as unknown as { processDebuggerPayload(p: unknown): void }).processDebuggerPayload(
        payload
      )
      return events
    }
    const EVAL = "/project/vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()'d code"

    it('a ray dump from a run here: source ray, the line in the code, no eval path shown as origin', () => {
      const [e] = ingest({
        uuid: 'u1',
        payloads: [
          {
            type: 'log',
            content: { values: ['Syncing 42 deployments'] },
            origin: { file: EVAL + "(87) : eval()'d code", line_number: 3 }
          }
        ]
      })
      expect(e.source).toBe('ray')
      expect(e.line).toBe(3)
    })

    it("only the app's own run (two evals: psysh's and the runner's) gives a run line", () => {
      const [mine] = ingest({
        uuid: 'r1',
        payloads: [
          {
            type: 'log',
            content: { values: ['x'] },
            origin: { file: EVAL + "(87) : eval()'d code", line_number: 5 }
          }
        ]
      })
      const [terminal] = ingest({
        uuid: 'r2',
        payloads: [
          { type: 'log', content: { values: ['x'] }, origin: { file: EVAL, line_number: 5 } }
        ]
      })
      expect(mine.line).toBe(5)
      expect(terminal.line).toBeUndefined()
    })

    it('a ray dump from elsewhere keeps its file and line, and no run line', () => {
      const [e] = ingest({
        uuid: 'u2',
        payloads: [
          {
            type: 'log',
            content: { values: ['x'] },
            origin: { file: '/app/Jobs/SyncSite.php', line_number: 42 }
          }
        ]
      })
      expect(e.line).toBeUndefined()
      expect(e.origin).toMatchObject({ file: '/app/Jobs/SyncSite.php', line_number: 42 })
    })

    it("ray's own type labels (Boolean, Null, Table) are not labels", () => {
      const evs = ingest({
        uuid: 'u3',
        payloads: [
          { type: 'custom', content: { content: true, label: 'Boolean' } },
          { type: 'custom', content: { content: null, label: 'Null' } },
          { type: 'table', content: { values: { id: 7 }, label: 'Table' } },
          { type: 'custom', content: { content: 'x', label: 'mine' } }
        ]
      })
      expect(evs.map((e) => e.label)).toEqual([undefined, undefined, undefined, 'mine'])
    })

    it('an exception object passed to ray() is read as an exception', () => {
      const [e] = ingest({
        uuid: 'u4',
        payloads: [
          {
            type: 'log',
            content: {
              values: [
                "RuntimeException#1\n(\n    [*:message] => 'Card declined for invoice 1042'\n    [*:code] => 0\n    [*:file] => '/x.php'\n    [*:line] => 3\n)"
              ]
            }
          }
        ]
      })
      expect(e.type).toBe('exception')
      expect(e.content).toMatchObject({
        class: 'RuntimeException',
        message: 'Card declined for invoice 1042'
      })
    })

    it('LaraDumps: source laradumps, the clean var_export text, its inline label', () => {
      const [e] = ingest({
        id: 'ld-2',
        type: 'dump',
        dump: {
          dump: '<pre class=sf-dump>…</pre>',
          original_content: "[\n    'queue' => 'emails',\n]",
          variable_type: 'array'
        },
        ide_handle: { path: 'empty', real_path: '', line: '' },
        with_label: { label: 'inline' }
      })
      expect(e.source).toBe('laradumps')
      expect(e.content).toBe("[\n    'queue' => 'emails',\n]")
      expect(e.label).toBe('inline')
      expect(e.origin).toBeUndefined()
    })

    it('LaraDumps: a following label payload is passed on as a label for that dump', () => {
      const [e] = ingest({
        id: 'ld-3',
        type: 'label',
        label: [],
        with_label: { label: 'queue' },
        ide_handle: { real_path: '', line: '' }
      })
      expect(e).toMatchObject({
        id: 'ld-3',
        type: 'label',
        content: 'queue',
        label: 'queue',
        source: 'laradumps'
      })
    })

    it('LaraDumps: a colour payload carries the colour name', () => {
      const [e] = ingest({
        id: 'ld-5',
        type: 'color',
        color: { color: 'red', original_content: 'red' },
        with_label: { label: '' },
        ide_handle: { real_path: '' }
      })
      expect(e).toMatchObject({ id: 'ld-5', type: 'color', content: 'red' })
    })

    it('an object whose class ends in Error is an exception only when it has the exception fields', () => {
      const [dto] = ingest({
        uuid: 'e1',
        payloads: [
          {
            type: 'log',
            content: { values: ["App\\Data\\ImportError#3\n(\n    [*:message] => 'row 4'\n)"] }
          }
        ]
      })
      expect(dto.type).toBe('log')
    })

    it('LaraDumps: an origin when ide_handle has one', () => {
      const [e] = ingest({
        id: 'ld-4',
        type: 'dump',
        dump: { dump: 'plain', original_content: 'plain', variable_type: 'string' },
        ide_handle: { real_path: '/app/Http/Controllers/HomeController.php', line: '12' }
      })
      expect(e.origin).toMatchObject({
        file: '/app/Http/Controllers/HomeController.php',
        line_number: 12
      })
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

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

  describe('every payload type (captured from ray 1.48 / laravel-ray 1.43 / laradumps 5.4)', () => {
    const ingest = (...payloads: unknown[]): DebuggerEvent[] => {
      const events: DebuggerEvent[] = []
      service.on('rayEvent', (e: DebuggerEvent) => events.push(e))
      const s = service as unknown as { processDebuggerPayload(p: unknown): void }
      for (const p of payloads) s.processDebuggerPayload(p)
      return events
    }
    const ray = (type: string, content: unknown, file = '/app/Jobs/Sync.php') => ({
      uuid: `u-${type}`,
      payloads: [{ type, content, origin: { file, line_number: 7 } }]
    })
    const ds = (type: string, body: Record<string, unknown>) => ({
      id: `d-${type}`,
      type,
      ide_handle: { real_path: '', line: '' },
      with_label: { label: '' },
      ...body
    })
    const SF = (inner: string) =>
      `<pre class=sf-dump id=sf-dump-1 data-indent-pad="  ">${inner}</pre><script>Sfdump("sf-dump-1")</script>`

    it('a terminal Tinker (one eval) or a vendor file is no origin', () => {
      const EVAL = "/p/vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()'d code"
      const [terminal, vendor, app] = ingest(
        ray('log', { values: ['x'] }, EVAL),
        ray('executed_query', { sql: 'select 1' }, '/p/vendor/laravel/framework/src/Facade.php'),
        ray('log', { values: ['x'] })
      )
      expect(terminal.origin).toBeUndefined()
      expect(vendor.origin).toBeUndefined()
      expect(app.origin).toMatchObject({ file: '/app/Jobs/Sync.php' })
    })

    it('commands to the Ray app are dropped, except the ones the panel acts on (pause has its own test)', () => {
      const events = ingest(
        ...['hide', 'confetti', 'size', 'expand', 'screen_color', 'show_app', 'hide_app'].map((t) =>
          ray(t, {})
        ),
        ds('screen', { screen: { original_content: 'Other' } }),
        ds('context', { context: { context: [] } }),
        ray('separator', []),
        ray('new_screen', { name: 'screen two' }),
        ray('clear_all', []),
        ds('clear', { clear: [] }),
        ray('remove', []),
        ray('notify', { value: 'hello' })
      )
      expect(events.map((e) => [e.type, e.content])).toEqual([
        ['separator', ''],
        ['separator', 'screen two'],
        ['clear_all', null],
        ['clear_all', null],
        ['remove', null],
        ['notify', 'hello']
      ])
    })

    it('ds()->isJson() and ->contains() pass on as checks for the store to fold onto their dump', () => {
      const [json, contains] = ingest(
        ds('json_validate', { json_validate: [] }),
        ds('validate', {
          validate: {
            type: 'contains',
            content: 'world',
            is_case_sensitive: false,
            is_whole_word: false
          }
        })
      )
      expect(json.type).toBe('json_validate')
      expect(contains.type).toBe('validate')
      expect(contains.content).toMatchObject({ type: 'contains', content: 'world' })
    })

    it('a LaraDumps model is a model, its attributes the dump text', () => {
      const [e] = ingest(
        ds('model', {
          model: {
            relations: [],
            className: 'App\\Models\\Invoice',
            attributes: [
              SF(
                '<span class=sf-dump-note>array:1</span> [<samp data-depth=1 class=sf-dump-expanded>\n  "<span class=sf-dump-key>amount_cents</span>" => <span class=sf-dump-num>5</span>\n</samp>]\n'
              ),
              '812541826'
            ]
          }
        })
      )
      expect(e.type).toBe('eloquent_model')
      expect(e.content).toEqual({
        class_name: 'App\\Models\\Invoice',
        attributes: 'array:1 [\n  "amount_cents" => 5\n]'
      })
    })

    it('JSON from either package is json with the decoded value, text when it does not decode', () => {
      const [a, b, c] = ingest(
        ds('json', { json: { string: '{"a":1}', original_content: '{"a":1}' } }),
        ray('json_string', { value: '{"user":{"id":1}}' }),
        ray('json_string', { value: '{oops' })
      )
      expect([a.type, a.content]).toEqual(['json', { a: 1 }])
      expect([b.type, b.content]).toEqual(['json', { user: { id: 1 } }])
      expect([c.type, c.content]).toEqual(['json', '{oops'])
    })

    it('a LaraDumps timer is a measure: started, then the time since the start of that name', () => {
      const [start, stop] = ingest(
        ds('time_track', {
          time_track: { tracker_id: 'a', time: 1000.5, original_content: 't' },
          with_label: { label: 't' }
        }),
        ds('time_track', {
          time_track: {
            tracker_id: 'b',
            time: 1000.556,
            end_time: 1000.556001,
            original_content: 't'
          },
          with_label: { label: 't' }
        })
      )
      expect([start.type, start.content]).toEqual(['measure', { name: 't', time: 0, maxMemory: 0 }])
      expect(stop.type).toBe('measure')
      expect((stop.content as { time: number }).time).toBeCloseTo(56, 0)
    })

    it('a LaraDumps benchmark is a table of dump text', () => {
      const [e] = ingest(
        ds('table_v2', {
          table_v2: {
            values: {
              'Closure 0': [SF('"<span class=sf-dump-str>0 ms</span>"'), '2072590316']
            }
          }
        })
      )
      expect([e.type, e.content]).toEqual(['table', { 'Closure 0': '"0 ms"' }])
    })

    it("Ray's custom text, XML, HTML, markdown and images arrive without markup", () => {
      const events = ingest(
        ray('custom', { content: 'plain&nbsp;text', label: 'Text' }),
        ray('custom', {
          content: '&lt;a&gt;<br>&nbsp;&nbsp;&lt;b&gt;1&lt;/b&gt;<br>&lt;/a&gt;',
          label: 'XML'
        }),
        ray('custom', { content: '<b>bold</b>', label: 'HTML' }),
        ray('custom', {
          content: '<style>a { x:y }</style><div class="w-100">Title</div>',
          label: 'Markdown'
        }),
        ray('custom', { content: '<img src="https://example.com/x.png" alt="" />', label: 'Image' })
      )
      expect(events.map((e) => (e.content as { content: string }).content)).toEqual([
        'plain text',
        '<a>\n  <b>1</b>\n</a>',
        'bold',
        'Title',
        'https://example.com/x.png'
      ])
    })

    it('table cells that are markup become their text; other cells stay as written', () => {
      const [env] = ingest(
        ray('table', {
          values: {
            APP_KEY: '<div class="text-gray-400">base64:abc=</div>',
            Event: '<code>Key written</code>',
            Note: 'a < b',
            Value: 1
          },
          label: 'Cache'
        })
      )
      expect(env.content).toEqual({
        APP_KEY: 'base64:abc=',
        Event: 'Key written',
        Note: 'a < b',
        Value: 1
      })
    })

    it('a LaraDumps object is read from its dump, not from original_content', () => {
      const [e] = ingest(
        ds('dump', {
          dump: {
            dump: SF(
              '<span class=sf-dump-note>Closure()</span> {<a class=sf-dump-ref>#6079</a><samp data-depth=1 class=sf-dump-expanded>\n  <span class=sf-dump-meta>line</span>: "<span class=sf-dump-str>1 to 1</span>"\n</samp>}\n'
            ),
            original_content: '(object) array(\n)',
            variable_type: 'object'
          }
        })
      )
      expect(e.content).toBe('Closure() {#6079\n  line: "1 to 1"\n}')
    })

    it('a LaraDumps origin in a terminal Tinker or in vendor/ is no origin either', () => {
      const [terminal, vendor] = ingest(
        ds('dump', {
          dump: { dump: 'x', original_content: 'x', variable_type: 'string' },
          ide_handle: {
            real_path: "/p/vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()'d code",
            line: '8'
          }
        }),
        ds('queries', {
          queries: { sql: 'select 1' },
          ide_handle: { real_path: '/p/vendor/laravel/framework/src/Facade.php', line: '363' }
        })
      )
      expect(terminal.origin).toBeUndefined()
      expect(vendor.origin).toBeUndefined()
    })

    it("a LaraDumps dump from the app's run carries its run line (the runner sets the frame)", () => {
      const [e] = ingest(
        ds('dump', {
          dump: { dump: 'x', original_content: 'x', variable_type: 'string' },
          ide_handle: {
            real_path:
              "vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()'d code(75) : eval()'d code",
            line: '5'
          }
        })
      )
      expect(e.line).toBe(5)
      expect(e.origin).toBeUndefined()
    })

    it('a LaraDumps type without its own reader still has its dump HTML read', () => {
      const [e] = ingest(
        ds('log_application', {
          log_application: {
            message: 'ctx',
            level: 'info',
            context: [SF('<span class=sf-dump-num>1</span>'), '504305935']
          }
        })
      )
      expect(e.content).toMatchObject({ message: 'ctx', context: '1' })
    })

    it("in a trace, the frame of the code run here is the app's, not vendor", () => {
      const RUN =
        "/p/vendor/psy/psysh/src/ExecutionClosure.php(41) : eval()'d code(87) : eval()'d code"
      const [trace] = ingest(
        ray('trace', {
          frames: [
            { file_name: RUN, line_number: 2, class: null, method: 'eval', vendor_frame: true }
          ]
        })
      )
      expect((trace.content as { frames: unknown[] }).frames[0]).toMatchObject({
        isVendor: false,
        isUser: true
      })
    })

    it("Ray's trace and caller carry frames", () => {
      const [trace, caller] = ingest(
        ray('trace', {
          frames: [
            {
              file_name: '/app/Jobs/Sync.php',
              line_number: 3,
              class: 'App\\Jobs\\Sync',
              method: 'handle',
              vendor_frame: false
            },
            {
              file_name: '/p/vendor/x/Y.php',
              line_number: 9,
              class: null,
              method: 'call',
              vendor_frame: true
            }
          ]
        }),
        ray('caller', {
          frame: {
            file_name: '/app/Http/Kernel.php',
            line_number: 41,
            class: null,
            method: 'boot',
            vendor_frame: false
          }
        })
      )
      expect(trace.content).toEqual({
        frames: [
          { file: '/app/Jobs/Sync.php', line: 3, call: 'App\\Jobs\\Sync::handle', isVendor: false },
          { file: '/p/vendor/x/Y.php', line: 9, call: 'call', isVendor: true }
        ]
      })
      expect(caller.content).toEqual({
        frames: [{ file: '/app/Http/Kernel.php', line: 41, call: 'boot', isVendor: false }]
      })
    })
  })

  it('ray()->pause(): a lock is listed, held while Ray polls, and released by Continue or Stop', async () => {
    const port = 24000 + Math.floor(Math.random() * 1000)
    expect((await service.startServer(port)).success).toBe(true)
    const events: DebuggerEvent[] = []
    service.on('rayEvent', (e: DebuggerEvent) => events.push(e))
    const base = `http://127.0.0.1:${port}`
    const lock = async (name: string) => (await fetch(`${base}/locks/${name}?hostname=h`)).json()
    try {
      // Ray's availability check expects a 404
      expect((await fetch(`${base}/_availability_check`)).status).toBe(404)
      for (const name of ['abc', 'def']) {
        await fetch(base, {
          method: 'POST',
          body: JSON.stringify({
            uuid: `u-${name}`,
            payloads: [{ type: 'create_lock', content: { name } }]
          })
        })
      }
      expect(events.map((e) => [e.type, e.content])).toEqual([
        ['pause', 'abc'],
        ['pause', 'def']
      ])
      expect(await lock('abc')).toEqual({ active: true, stop_execution: false })
      service.releaseLock('abc', false)
      expect(await lock('abc')).toEqual({ active: false, stop_execution: false })
      service.releaseLock('def', true)
      expect(await lock('def')).toEqual({ active: false, stop_execution: true })
      // a lock it never heard of is not held
      expect(await lock('nope')).toEqual({ active: false, stop_execution: false })
    } finally {
      await service.stopServer()
    }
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

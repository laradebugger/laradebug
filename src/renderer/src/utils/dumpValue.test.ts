import { describe, it, expect } from 'vitest'
import { dumpValue, dumpPreview, previewText, dumpKind } from './dumpValue'
import type { DebuggerEvent } from '@shared/types'

const ev = (type: string, content: unknown, extra: Partial<DebuggerEvent> = {}): DebuggerEvent => ({
  id: 'x',
  timestamp: '2026-10-08T18:52:47.000Z',
  type,
  content,
  ...extra
})

describe('dumpValue', () => {
  it('ray arrays (short var_export) and LaraDumps original_content become trees', () => {
    expect(
      dumpValue(ev('log', "[\n    'site' => 'shop',\n    'retries' => 3,\n]"), 50)
    ).toMatchObject({ t: 'array', count: 2 })
    expect(
      dumpValue(ev('dump', "[\n    'queue' => 'emails',\n]", { source: 'laradumps' }), 50)
    ).toMatchObject({ t: 'array', count: 1 })
  })

  it('a table and ray()->json() are JSON trees; ray(true) is a bool', () => {
    expect(dumpValue(ev('table', { id: 7, name: 'Ada' }), 50)).toMatchObject({
      t: 'array',
      count: 2,
      list: false
    })
    expect(dumpValue(ev('json', '{"user":{"id":1}}'), 50)).toMatchObject({ t: 'array', count: 1 })
    expect(dumpValue(ev('custom', { content: true, label: 'Boolean' }), 50)).toEqual({
      t: 'bool',
      v: true
    })
    expect(dumpValue(ev('custom', { content: null, label: 'Null' }), 50)).toEqual({ t: 'null' })
  })

  it('a Symfony dump becomes a tree; a model is its class with its attributes', () => {
    expect(
      dumpValue(
        ev('dump', 'Illuminate\\Support\\Collection {#5\n  #items: array:1 [\n0 => 10\n]\n}'),
        50
      )
    ).toMatchObject({ t: 'object' })
    expect(
      dumpValue(
        ev('eloquent_model', {
          class_name: 'App\\Models\\Invoice',
          attributes: 'array:2 [\n  "amount_cents" => 1250\n  "total_label" => "12.50"\n]'
        }),
        50
      )
    ).toMatchObject({
      t: 'object',
      class: 'App\\Models\\Invoice',
      props: [{ n: 'amount_cents' }, { n: 'total_label' }]
    })
  })

  it("ray()->json() arrives as { content: '<a Symfony dump>' }: still a tree", () => {
    expect(
      dumpValue(
        ev('custom', {
          content: 'array:1 [\n  "user" => array:1 [\n    "id" => 1\n  ]\n]',
          label: ''
        }),
        50
      )
    ).toMatchObject({
      t: 'array',
      count: 1
    })
  })

  it('plain text, an exception and a measure have no tree', () => {
    expect(dumpValue(ev('log', 'Syncing 42 deployments'), 50)).toBeNull()
    expect(dumpValue(ev('exception', { class: 'RuntimeException', message: 'x' }), 50)).toBeNull()
    expect(
      dumpValue(ev('measure', { name: 'default', time: 126.2, maxMemory: 42467328 }), 50)
    ).toBeNull()
  })

  it('a tree is bounded by maxItems', () => {
    const big = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`k${i}`, i]))
    expect(dumpValue(ev('table', big), 10)).toMatchObject({ count: 80, cut: true })
  })
})

describe('dumpPreview', () => {
  it('one line per kind: arrays briefly, strings quoted, scalars, a measure, an exception', () => {
    expect(
      previewText(
        dumpPreview(
          ev(
            'log',
            "[\n    'site' => 'shop',\n    'status' => 'active',\n    'region' => 'eu',\n    'retries' => 3,\n]"
          ),
          50
        )
      )
    ).toBe("['site' => 'shop', 'status' => 'active', 'region' => 'eu', … 1 more]")
    expect(previewText(dumpPreview(ev('log', 'Syncing 42 deployments'), 50))).toBe(
      "'Syncing 42 deployments'"
    )
    expect(previewText(dumpPreview(ev('log', '42'), 50))).toBe('42')
    expect(previewText(dumpPreview(ev('custom', { content: true, label: 'Boolean' }), 50))).toBe(
      'true'
    )
    expect(
      previewText(
        dumpPreview(ev('measure', { name: 'default', time: 126.2, maxMemory: 42467328 }), 50)
      )
    ).toBe('126 ms · 40.5 MB')
    expect(
      previewText(
        dumpPreview(ev('exception', { class: 'RuntimeException', message: 'Card declined' }), 50)
      )
    ).toBe('RuntimeException Card declined')
    expect(
      previewText(
        dumpPreview(
          ev('eloquent_model', {
            class_name: 'App\\Models\\Invoice',
            attributes: 'array:1 [\n  "amount_cents" => 1250\n]'
          }),
          50
        )
      )
    ).toBe('Invoice {amount_cents: 1250}')
  })

  it('a custom dump with plain text previews as that text, not as JSON', () => {
    expect(previewText(dumpPreview(ev('custom', { content: 'hello', label: 'mine' }), 50))).toBe(
      "'hello'"
    )
  })

  it("a measure's first call only starts the timer", () => {
    expect(
      previewText(dumpPreview(ev('measure', { name: 'default', time: 0, maxMemory: 0 }), 50))
    ).toBe('timer started')
  })

  it('parts carry the colour they are drawn in', () => {
    const parts = dumpPreview(ev('table', { id: 7, name: 'Ada' }), 50)
    expect(parts.find((p) => p.text === "'Ada'")?.tone).toBe('string')
    expect(parts.find((p) => p.text === '7')?.tone).toBe('number')
    expect(parts.find((p) => p.text === "'id'")?.tone).toBe('key')
  })
})

describe('every payload type', () => {
  const CARBON =
    'Illuminate\\Support\\Carbon @1791495876 {#5564\n  #endOfTime: false\ndate: 2026-10-08 21:44:36.573205 UTC (+00:00)\n}'

  it('a date, from ray()->carbon() or a dumped Carbon, previews as the date', () => {
    const ray = ev('carbon', { formatted: '2026-10-08 21:44:36', timestamp: 1, timezone: 'UTC' })
    expect(previewText(dumpPreview(ray, 50))).toBe('Carbon 2026-10-08 21:44:36 UTC')
    expect(dumpKind(ray, 50)).toBe('date')
    expect(previewText(dumpPreview(ev('dump', CARBON), 50))).toBe(
      'Carbon 2026-10-08 21:44:36.573205 UTC (+00:00)'
    )
  })

  it('a Symfony dump inside a value (a table cell, a log context) is read as a value', () => {
    const table = dumpValue(
      ev('table', { 'Closure 0': 'array:1 [\n  "Total Time" => "0 ms"\n]' }),
      50
    )
    expect(table?.t === 'array' && table.items[0].v).toMatchObject({ t: 'array', count: 1 })
    const log = dumpValue(
      ev('log_application', { message: 'ctx', context: 'array:1 [\n  "user" => 1\n]' }),
      50
    )
    expect(log?.t === 'array' && log.items.find((i) => i.k === 'context')?.v).toMatchObject({
      t: 'array'
    })
  })

  it('a trace and a caller preview their frames, and open as a stack rather than a tree', () => {
    const frames = [
      { file: '/p/vendor/x/Y.php', line: 9, call: 'call', isVendor: true },
      { file: '/app/Jobs/Sync.php', line: 3, call: 'App\\Jobs\\Sync::handle', isVendor: false }
    ]
    const trace = ev('trace', { frames })
    expect(previewText(dumpPreview(trace, 50))).toBe('2 frames · Jobs/Sync.php:3')
    expect(dumpKind(trace, 50)).toBe('trace')
    expect(dumpValue(trace, 50)).toBeNull()
    const caller = ev('caller', { frames: [frames[1]] })
    expect(previewText(dumpPreview(caller, 50))).toBe('Jobs/Sync.php:3 App\\Jobs\\Sync::handle')
    expect(dumpKind(caller, 50)).toBe('caller')
  })

  it('json that did not decode is its text', () => {
    expect(dumpValue(ev('json', '{oops'), 50)).toBeNull()
    expect(previewText(dumpPreview(ev('json', '{oops'), 50))).toBe("'{oops'")
  })
})

describe('events, views and mail', () => {
  it('each previews as what it is', () => {
    const event = ev('event', { name: 'App\\Events\\InvoicePaid', event: null, payload: null })
    expect(previewText(dumpPreview(event, 50))).toBe('event App\\Events\\InvoicePaid')
    expect(dumpKind(event, 50)).toBe('event')
    const view = ev('view', {
      view_path: '/app/resources/views/welcome.blade.php',
      view_path_relative_to_project_root: 'resources/views/welcome.blade.php',
      data: {}
    })
    expect(previewText(dumpPreview(view, 50))).toBe('view resources/views/welcome.blade.php')
    expect(dumpKind(view, 50)).toBe('view')
    const mail = ev('mailable', {
      html: 'Hi',
      subject: 'Your invoice',
      to: [{ email: 'ada@example.com', name: 'Ada' }],
      from: [],
      cc: [],
      bcc: []
    })
    expect(previewText(dumpPreview(mail, 50))).toBe('mail Your invoice → ada@example.com')
    expect(dumpKind(mail, 50)).toBe('mail')
  })
})

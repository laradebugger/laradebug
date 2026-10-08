import { describe, it, expect } from 'vitest'
import { dumpValue, dumpPreview, previewText } from './dumpValue'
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

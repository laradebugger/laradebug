import { describe, it, expect } from 'vitest'
import type { ValueNode } from '@shared/types'
import {
  defaultView,
  toRows,
  toJson,
  summary,
  boundNote,
  isRowList,
  autoJson,
  fromJson
} from './valueTree'

const str = (v: string): ValueNode => ({ t: 'string', v, len: v.length })
const int = (v: number): ValueNode => ({ t: 'int', v })
const model = (id: number, name: string): ValueNode => ({
  t: 'model',
  class: 'App\\Models\\User',
  id,
  table: 'users',
  key: { name: 'id', value: id },
  exists: true,
  attributes: [
    { n: 'id', vis: 'public', v: int(id) },
    { n: 'name', vis: 'public', v: str(name) }
  ],
  casts: {},
  dirty: [],
  relations: []
})
const list = (
  items: ValueNode[],
  extra: Partial<Extract<ValueNode, { t: 'array' }>> = {}
): ValueNode => ({
  t: 'array',
  list: true,
  count: items.length,
  items: items.map((v, k) => ({ k, v })),
  ...extra
})
const assoc = (entries: [string, ValueNode][]): ValueNode => ({
  t: 'array',
  list: false,
  count: entries.length,
  items: entries.map(([k, v]) => ({ k, v }))
})

describe('valueTree', () => {
  it('picks the model view for a model, the table for rows, the tree otherwise', () => {
    expect(defaultView(model(1, 'a'))).toBe('model')
    expect(defaultView(list([model(1, 'a'), model(2, 'b')]))).toBe('table')
    expect(defaultView(list([assoc([['a', int(1)]]), assoc([['a', int(2)]])]))).toBe('table')
    expect(defaultView(list([int(1), int(2)]))).toBe('tree')
    expect(defaultView(str('x'))).toBe('tree')
    expect(isRowList(list([]))).toBe(false)
  })

  it('builds rows with the union of keys and summaries for nested values', () => {
    const rows = toRows(
      list([
        assoc([
          ['a', int(1)],
          ['n', list([int(1), int(2)])]
        ]),
        assoc([['b', str('x')]])
      ])
    )
    expect(rows).toEqual([
      { a: 1, n: 'array (2)', b: undefined },
      { a: undefined, n: undefined, b: 'x' }
    ])
    expect(Object.keys(rows[0])).toEqual(['a', 'n', 'b'])
  })

  it('serialises models to attributes, hides non-public props and marks cuts', () => {
    const obj: ValueNode = {
      t: 'object',
      class: 'Foo',
      id: 9,
      count: 2,
      props: [
        { n: 'pub', vis: 'public', v: int(1) },
        { n: 'sec', vis: 'private', v: int(2) }
      ]
    }
    expect(toJson(model(1, 'a'))).toEqual({ id: 1, name: 'a' })
    expect(toJson(obj)).toEqual({ pub: 1 })
    expect(toJson(list([int(1)], { count: 300, cut: true }))).toEqual([1, '… 1 of 300'])
    expect(
      toJson({ t: 'date', class: 'Carbon', v: '2026-10-04T10:00:00+02:00', tz: 'Europe/Amsterdam' })
    ).toBe('2026-10-04T10:00:00+02:00')
    expect(toJson({ t: 'enum', class: 'Suit', case: 'Hearts', value: 'H' })).toBe('H')
    expect(toJson({ t: 'float', v: 'NAN' })).toBe('NAN')
  })

  it('summarises nodes', () => {
    expect(summary(model(5, 'a'))).toBe('User #5')
    expect(summary(list([int(1), int(2)]))).toBe('array (2)')
    expect(
      summary({
        t: 'collection',
        class: 'Illuminate\\Support\\Collection',
        id: 1,
        items: [],
        count: 1284,
        model: null
      })
    ).toBe('Collection (1,284)')
    expect(summary({ t: 'string', v: 'abcdef', len: 2_200_000, cut: true })).toBe(
      '"abcdef…" (2.1 MB)'
    )
    expect(summary({ t: 'closure', sig: 'function ($n)', file: null, line: null })).toBe(
      'function ($n)'
    )
    expect(summary({ t: 'ref', id: 3 })).toBe('↩ #3')
  })

  it('describes the bound that applied to the top node', () => {
    const limits = { maxItems: 200, maxString: 10000, maxDepth: 8 }
    expect(boundNote(list([int(1)], { count: 1284, cut: true }), limits)).toBe(
      '1 of 1,284 items captured'
    )
    expect(boundNote({ t: 'string', v: 'x', len: 2_200_000, cut: true }, limits)).toBe(
      'string cut at 10 KB of 2.1 MB'
    )
    expect(boundNote(list([int(1)]), limits)).toBeNull()
  })

  it('offers JSON by default only for arrays and collections, never for objects or models', () => {
    expect(autoJson(list([int(1)]))).toBe(true)
    expect(autoJson({ t: 'collection', class: 'C', id: 1, items: [], count: 0, model: null })).toBe(
      true
    )
    expect(autoJson(model(1, 'a'))).toBe(false)
    expect(autoJson({ t: 'object', class: 'Foo', id: 9, count: 0, props: [] })).toBe(false)
    expect(autoJson(str('x'))).toBe(false)
  })

  it('turns parsed JSON into a bounded tree', () => {
    const node = fromJson({ a: [1, 2, 3], b: { c: null } }, 2)
    expect(node).toMatchObject({ t: 'array', list: false, count: 2 })
    const a = (node as Extract<ValueNode, { t: 'array' }>).items[0].v
    expect(a).toMatchObject({ t: 'array', list: true, count: 3, cut: true })
    expect((a as Extract<ValueNode, { t: 'array' }>).items).toHaveLength(2)
  })

  it('an object rebuilt from text (no PHP object id, 0) is named by its class alone', () => {
    expect(
      summary({ t: 'object', class: 'App\\Models\\Invoice', id: 0, props: [], count: 0 })
    ).toBe('Invoice')
    expect(
      summary({ t: 'object', class: 'App\\Models\\Invoice', id: 7, props: [], count: 0 })
    ).toBe('Invoice #7')
  })
})

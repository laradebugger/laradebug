import { describe, it, expect } from 'vitest'
import type { ValueNode } from '@shared/types'
import { preview, previewHtml, previewText } from './preview'

const str = (v: string): ValueNode => ({ t: 'string', v, len: v.length })
const int = (v: number): ValueNode => ({ t: 'int', v })
const model = (attributes: [string, ValueNode][], key = 1): ValueNode => ({
  t: 'model',
  class: 'App\\Models\\User',
  id: 42,
  table: 'users',
  key: { name: 'id', value: key },
  exists: true,
  attributes: attributes.map(([n, v]) => ({ n, vis: 'public' as const, v })),
  casts: {},
  dirty: [],
  relations: []
})

const text = (node: ValueNode) => preview(node).map((l) => l.map((t) => t.text).join(''))

describe('preview', () => {
  it('shows a scalar on one line', () => {
    expect(text(int(3))).toEqual(['3'])
    expect(text({ t: 'null' })).toEqual(['null'])
    expect(text(str('hi'))).toEqual(['"hi"'])
  })

  it('cuts a long string and keeps it on one line', () => {
    const long = 'x'.repeat(100) + '\nsecond'
    expect(text(str(long))).toEqual([`"${'x'.repeat(40)}…"`])
  })

  it('lists the first entries of a model, then how many more, then the closer', () => {
    const node = model([
      ['id', int(1)],
      ['name', str('Robert')],
      ['email', str('robert@example.com')],
      ['created_at', str('2026-10-04')],
      ['updated_at', str('2026-10-04')]
    ])
    expect(text(node)).toEqual([
      'User #1 {',
      '  id: 1,',
      '  name: "Robert",',
      '  email: "robert@example.com",',
      '  … 2 more',
      '}'
    ])
  })

  it('shows a whole small model without a more line', () => {
    expect(text(model([['id', int(1)]]))).toEqual(['User #1 {', '  id: 1', '}'])
  })

  it('counts a collection by its true count, not by what was captured', () => {
    const node: ValueNode = {
      t: 'collection',
      class: 'Illuminate\\Database\\Eloquent\\Collection',
      id: 7,
      items: Array.from({ length: 10 }, (_, i) => ({
        k: i,
        v: model([['id', int(i + 1)]], i + 1)
      })),
      count: 100,
      model: 'App\\Models\\User',
      cut: true
    }
    expect(text(node)).toEqual([
      'Collection (100) [',
      '  0 => User #1 {…},',
      '  1 => User #2 {…},',
      '  2 => User #3 {…},',
      '  … 97 more',
      ']'
    ])
  })

  it('shows nested containers as one line each and an empty array as []', () => {
    const node: ValueNode = {
      t: 'array',
      list: false,
      count: 2,
      items: [
        { k: 'a', v: int(1) },
        { k: 'b', v: { t: 'array', list: true, count: 3, items: [] } }
      ]
    }
    expect(text(node)).toEqual(['array (2) [', '  "a" => 1,', '  "b" => array (3) […]', ']'])
    expect(text({ t: 'array', list: true, count: 0, items: [] })).toEqual(['[]'])
  })

  it('previews a block without a tree from the first lines of its dump', () => {
    const dump = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`).join('\n')
    expect(previewText(dump)).toEqual(['line 1', 'line 2', 'line 3', 'line 4', '… 8 more lines'])
    expect(previewText('just one')).toEqual(['just one'])
  })

  it('renders the lines as escaped, coloured HTML', () => {
    const html = previewHtml(preview(model([['name', str('<b>')]])))
    expect(html).toContain('&lt;b&gt;')
    expect(html).toContain('class="pv-str"')
    expect(html.match(/class="pv-line"/g)).toHaveLength(3)
  })
})

import { describe, it, expect } from 'vitest'
import { parseSfDump } from './sfDump'

describe('parseSfDump', () => {
  it('scalars: a quoted string, numbers, booleans, null', () => {
    expect(parseSfDump('"hello"')).toEqual({ t: 'string', v: 'hello', len: 5 })
    expect(parseSfDump('42')).toEqual({ t: 'int', v: 42 })
    expect(parseSfDump('1.5')).toEqual({ t: 'float', v: 1.5 })
    expect(parseSfDump('true')).toEqual({ t: 'bool', v: true })
    expect(parseSfDump('null')).toEqual({ t: 'null' })
  })

  it('an array with string and int keys, nested, whatever the indentation', () => {
    const node = parseSfDump(
      'array:3 [\n  "queue" => "emails"\n  "pending" => 17\n  "tags" => array:2 [\n0 => "a"\n1 => "b"\n  ]\n]'
    )
    expect(node).toMatchObject({ t: 'array', count: 3, list: false })
    if (node?.t !== 'array') throw new Error()
    expect(node.items.map((i) => i.k)).toEqual(['queue', 'pending', 'tags'])
    expect(node.items[2].v).toMatchObject({ t: 'array', list: true, count: 2 })
  })

  it('an object with public, protected and private properties', () => {
    const node = parseSfDump(
      'Illuminate\\Support\\Collection {#5940\n  #items: array:3 [\n    0 => 10\n1 => 20\n2 => 30\n  ]\n  #escapeWhenCastingToString: false\n  +name: "x"\n  -secret: null\n}'
    )
    expect(node).toMatchObject({ t: 'object', class: 'Illuminate\\Support\\Collection', id: 5940 })
    if (node?.t !== 'object') throw new Error()
    expect(node.props.map((p) => [p.n, p.vis])).toEqual([
      ['items', 'protected'],
      ['escapeWhenCastingToString', 'protected'],
      ['name', 'public'],
      ['secret', 'private']
    ])
    expect(node.props[0].v).toMatchObject({ t: 'array', count: 3 })
  })

  it('truncation markers: an array cut short is marked cut', () => {
    const node = parseSfDump('array:120 [\n  0 => 1\n  1 => 2\n  …118\n]')
    expect(node).toMatchObject({ t: 'array', count: 120, cut: true })
  })

  it('an empty array and an object shown collapsed', () => {
    expect(parseSfDump('[]')).toMatchObject({ t: 'array', count: 0 })
    expect(parseSfDump('App\\Models\\User {#12 …}')).toMatchObject({
      t: 'object',
      class: 'App\\Models\\User',
      cut: true
    })
  })

  it('text that is not a dump gives null, never a throw', () => {
    expect(parseSfDump('Syncing 42 deployments')).toBeNull()
    expect(parseSfDump('array:2 [ "a" => ')).toBeNull()
    expect(parseSfDump('')).toBeNull()
  })

  it("Carbon's header (`Class @123 {#id`) and its unprefixed meta line `date: …`", () => {
    const node = parseSfDump(
      'Illuminate\\Support\\Carbon @1791495876 {#5564\n  #endOfTime: false\n  -clock: null\n  #dumpProperties: array:1 [\n    0 => "date"\n  ]\ndate: 2026-10-08 21:44:36.573205 UTC (+00:00)\n}'
    )
    expect(node).toMatchObject({ t: 'object', class: 'Illuminate\\Support\\Carbon', id: 5564 })
    expect(node?.t === 'object' && node.props.map((p) => [p.n, p.vis, p.v])).toEqual([
      ['endOfTime', 'protected', { t: 'bool', v: false }],
      ['clock', 'private', { t: 'null' }],
      ['dumpProperties', 'protected', expect.objectContaining({ t: 'array' })],
      ['date', 'public', { t: 'string', v: '2026-10-08 21:44:36.573205 UTC (+00:00)', len: 39 }]
    ])
  })

  it('a closure: `Closure($a) {#id` with file and line', () => {
    const node = parseSfDump('Closure($a) {#5564\n  file: "/app/x.php"\n  line: "2 to 2"\n}')
    expect(node).toMatchObject({ t: 'object', class: 'Closure($a)', id: 5564 })
    expect(node?.t === 'object' && node.props.map((p) => p.n)).toEqual(['file', 'line'])
  })
})

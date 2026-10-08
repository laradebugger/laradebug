import { describe, it, expect } from 'vitest'
import { parseVarExport, parseLogValue } from './varExport'

const dump = `array (
  0 => 
  array (
    'id' => 1,
    'name' => 'Sally O\\'Dicki',
    'email' => 'dickens.leta@example.net',
    'ratio' => 0.5,
    'big' => 1.0E+25,
    'ok' => true,
    'gone' => NULL,
    'tags' => 
    array (
      0 => 'a',
      1 => 'b\\\\c',
    ),
  ),
)`

describe('parseVarExport', () => {
  it('parses nested arrays, every scalar kind and the string escapes', () => {
    expect(parseVarExport(dump)).toEqual([
      {
        id: 1,
        name: "Sally O'Dicki",
        email: 'dickens.leta@example.net',
        ratio: 0.5,
        big: 1e25,
        ok: true,
        gone: null,
        tags: ['a', 'b\\c']
      }
    ])
  })

  it('keeps a list a list and a map a map', () => {
    expect(parseVarExport("array (\n  0 => 'x',\n  1 => 'y',\n)")).toEqual(['x', 'y'])
    expect(parseVarExport("array (\n  5 => 'x',\n  'k' => 'y',\n)")).toEqual({ 5: 'x', k: 'y' })
    expect(parseVarExport('array (\n)')).toEqual([])
  })

  it('reads an exported object as a map with its class', () => {
    expect(parseVarExport("\\App\\Dto::__set_state(array(\n   'a' => 1,\n))")).toEqual({
      '@class': 'App\\Dto',
      a: 1
    })
  })

  it('returns undefined for anything that is not a var_export', () => {
    expect(parseVarExport('Undefined array key "missing"')).toBeUndefined()
    expect(parseVarExport("array ( 'a' => 1")).toBeUndefined()
    expect(parseVarExport('')).toBeUndefined()
  })
})

describe('parseLogValue', () => {
  it('takes JSON or a var_export, never a plain message or a bare scalar', () => {
    expect(parseLogValue('{"id": 1}')).toEqual({ id: 1 })
    expect(parseLogValue("array (\n  'id' => 1,\n)")).toEqual({ id: 1 })
    expect(parseLogValue('checked')).toBeNull()
    expect(parseLogValue('42')).toBeNull()
  })

  it('reads the short [ … ] form ray and LaraDumps write', () => {
    expect(
      parseVarExport(
        "[\n    'site' => 'shop',\n    'servers' => [    \n        0 => 'web-1',\n        1 => 'web-2',\n    ],\n    'retries' => 3,\n]"
      )
    ).toEqual({ site: 'shop', servers: ['web-1', 'web-2'], retries: 3 })
    expect(parseVarExport('[]')).toEqual([])
  })
})

import { describe, it, expect } from 'vitest'
import { tableColumns, cellText, cellKind, rowsToCsv, rowsToJson } from './rowTable'

const rows = [
  { id: 7, name: 'api.deployer.test', status: 'finished' },
  { id: 6, name: 'deployer.test', status: null, extra: { a: 1 } }
]

describe('rowTable', () => {
  it('takes the columns of every row in first-seen order', () => {
    expect(tableColumns(rows)).toEqual(['id', 'name', 'status', 'extra'])
    expect(tableColumns([])).toEqual([])
  })

  it('shows null as the word, a missing cell as nothing and objects as JSON', () => {
    expect(cellText(null)).toBe('null')
    expect(cellText(undefined)).toBe('')
    expect(cellText({ a: 1 })).toBe('{"a":1}')
    expect(cellText(false)).toBe('false')
    expect(cellText(1.5)).toBe('1.5')
  })

  it('names the kind of a cell for its colour', () => {
    expect(cellKind(null)).toBe('null')
    expect(cellKind(undefined)).toBe('null')
    expect(cellKind(3)).toBe('number')
    expect(cellKind(true)).toBe('number')
    expect(cellKind('x')).toBe('string')
    expect(cellKind([1])).toBe('other')
  })

  it('writes CSV with a header, empty nulls and quoted fields where needed', () => {
    const csv = rowsToCsv([
      { id: 1, note: 'plain', at: null },
      { id: 2, note: 'has, comma "and quotes"\nand a line', at: '2026-12-05' }
    ])
    expect(csv).toBe('id,note,at\n1,plain,\n2,"has, comma ""and quotes""\nand a line",2026-12-05')
  })

  it('writes CSV for the columns asked, in their order', () => {
    expect(rowsToCsv(rows, ['status', 'id'])).toBe('status,id\nfinished,7\n,6')
  })

  it('writes JSON with every column on every row', () => {
    expect(JSON.parse(rowsToJson(rows))).toEqual([
      { id: 7, name: 'api.deployer.test', status: 'finished', extra: null },
      { id: 6, name: 'deployer.test', status: null, extra: { a: 1 } }
    ])
  })
})

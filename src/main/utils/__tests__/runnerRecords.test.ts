import { describe, it, expect } from 'vitest'
import { RecordParser, RECORD_SEPARATOR as RS } from '../runnerRecords'

const record = (data: object): string => `\n${RS}LD ${JSON.stringify(data)}\n`

describe('RecordParser', () => {
  it('separates records from the text around them, in order', () => {
    const parser = new RecordParser()
    parser.push(
      `hello${record({ type: 'block', index: 1, label: '$x', line: 1, dump: '5' })}world\n`
    )

    expect(parser.finish()).toEqual([
      { kind: 'text', text: 'hello\n' },
      { kind: 'record', record: { type: 'block', index: 1, label: '$x', line: 1, dump: '5' } },
      { kind: 'text', text: 'world\n' }
    ])
  })

  it('parses a record that arrives in two chunks', () => {
    const parser = new RecordParser()
    const full = record({ type: 'end', reason: 'ok' })
    parser.push(full.slice(0, 12))
    parser.push(full.slice(12))

    // The newline after the JSON ends the record and is not text
    expect(parser.finish()).toEqual([
      { kind: 'text', text: '\n' },
      { kind: 'record', record: { type: 'end', reason: 'ok' } }
    ])
  })

  it('keeps a line that is not a valid record as text', () => {
    const parser = new RecordParser()
    parser.push(`${RS}not a record\n${RS}LD {broken\n`)

    expect(parser.finish()).toEqual([
      { kind: 'text', text: `${RS}not a record\n${RS}LD {broken\n` }
    ])
  })

  it('keeps a trailing separator with no newline as text when the stream ends', () => {
    const parser = new RecordParser()
    parser.push(`${RS}LD {"type":"end"`)

    expect(parser.finish()).toEqual([{ kind: 'text', text: `${RS}LD {"type":"end"` }])
  })

  it('merges consecutive text and ignores nothing between records', () => {
    const parser = new RecordParser()
    parser.push(record({ type: 'start', parser: null }))
    parser.push(record({ type: 'end', reason: 'ok' }))

    const kinds = parser.finish().map((item) => item.kind)
    expect(kinds).toEqual(['text', 'record', 'text', 'record'])
  })
})

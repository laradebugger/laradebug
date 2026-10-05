import { describe, it, expect } from 'vitest'
import { toCsv } from '../csv'

describe('toCsv', () => {
  it('writes a BOM, a header, CRLF rows; quotes commas, quotes and newlines; NULL empty; objects as JSON', () => {
    const csv = toCsv(
      ['id', 'name', 'meta'],
      [
        { id: 1, name: 'a,b', meta: null },
        { id: 2, name: 'say "hi"', meta: { k: 1 } },
        { id: 3, name: 'two\nlines', meta: undefined }
      ]
    )
    expect(csv).toBe(
      '﻿id,name,meta\r\n1,"a,b",\r\n2,"say ""hi""","{""k"":1}"\r\n3,"two\nlines",\r\n'
    )
  })
})

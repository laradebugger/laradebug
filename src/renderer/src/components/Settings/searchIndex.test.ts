import { describe, it, expect } from 'vitest'
import { SETTINGS_INDEX, searchSettings } from './searchIndex'

describe('searchSettings', () => {
  it('finds Capture’s execution timeout', () => {
    expect(searchSettings('timeout')).toContainEqual(
      expect.objectContaining({ page: 'capture', title: 'Execution timeout' })
    )
  })

  it('finds every port', () => {
    const hits = searchSettings('port').map((e) => `${e.page}:${e.title}`)
    expect(hits).toContain('capture:Server port')
    expect(hits).toContain('database:DB port')
  })

  it('matches case-insensitively on title, description and keywords', () => {
    expect(searchSettings('TIMEOUT').length).toBeGreaterThan(0)
    expect(searchSettings('ray()').map((e) => e.title)).toContain('Server port')
    expect(searchSettings('herd').map((e) => e.title)).toContain('PHP version')
    expect(searchSettings('ssh').map((e) => e.page)).toContain('remotes')
  })

  it('every word has to match, and an empty query finds nothing', () => {
    expect(searchSettings('db port').map((e) => e.title)).toEqual(['DB port'])
    expect(searchSettings('  ')).toEqual([])
  })

  it('every entry has a page and a key', () => {
    for (const e of SETTINGS_INDEX) {
      expect(e.page).toBeTruthy()
      expect(e.key).toBeTruthy()
    }
  })
})

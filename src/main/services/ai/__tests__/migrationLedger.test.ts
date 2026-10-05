import { describe, it, expect, beforeEach } from 'vitest'
import { migrationLedger } from '../migrationLedger'

const path = 'database/migrations/2026_10_05_101500_add_x.php'

describe('migrationLedger', () => {
  beforeEach(() => migrationLedger.clear())

  it('diffs a new proposal against a pending, declined or written one, not a migrated one', () => {
    expect(migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })).toEqual({
      previous: null,
      replacesFile: null
    })
    migrationLedger.settle('c', 'a', 'denied', null)
    expect(migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' })).toEqual({
      previous: 'v1',
      replacesFile: null
    })
    migrationLedger.settle('c', 'b', 'written', path)
    expect(migrationLedger.propose('c', { id: 'c3', name: 'add_x', source: 'v3' })).toEqual({
      previous: 'v2',
      replacesFile: path
    })
    migrationLedger.settle('c', 'c3', 'migrated', path)
    expect(migrationLedger.propose('c', { id: 'd', name: 'add_y', source: 'v4' })).toEqual({
      previous: null,
      replacesFile: null
    })
  })

  it('the ledger grants a replace only for the file the replaced proposal wrote, in that conversation', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    migrationLedger.settle('c', 'a', 'written', path)
    expect(migrationLedger.mayReplace('c', path)).toBe(false) // nothing replaces it yet
    migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' })
    expect(migrationLedger.mayReplace('c', path)).toBe(true)
    expect(migrationLedger.mayReplace('other', path)).toBe(false)
    expect(migrationLedger.mayReplace('c', 'database/migrations/2026_01_01_000000_other.php')).toBe(
      false
    )
  })

  it('follows Migrate and Roll back by path', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    migrationLedger.settle('c', 'a', 'written', path)
    migrationLedger.markPath(path, 'migrated')
    expect(migrationLedger.last('c')?.state).toBe('migrated')
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { migrationLedger } from '../migrationLedger'

const path = 'database/migrations/2026_10_05_101500_add_x.php'

describe('migrationLedger', () => {
  beforeEach(() => migrationLedger.clear())

  it('treats a proposal with the same name as a revision of a pending, declined or written one, not a migrated one', () => {
    expect(migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })).toEqual({
      previous: null,
      replacesFile: null,
      supersedes: null
    })
    migrationLedger.settle('c', 'a', 'denied', null)
    expect(migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' })).toEqual({
      previous: 'v1',
      replacesFile: null,
      supersedes: null
    })
    migrationLedger.settle('c', 'b', 'written', path)
    expect(migrationLedger.propose('c', { id: 'c3', name: 'add_x', source: 'v3' })).toEqual({
      previous: 'v2',
      replacesFile: path,
      supersedes: null
    })
    migrationLedger.settle('c', 'c3', 'migrated', path)
    expect(migrationLedger.propose('c', { id: 'd', name: 'add_x', source: 'v4' })).toEqual({
      previous: null,
      replacesFile: null,
      supersedes: null
    })
  })

  it('keeps proposals with another name apart: no diff, no replace', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    migrationLedger.settle('c', 'a', 'written', path)
    expect(
      migrationLedger.propose('c', { id: 'b', name: 'add_index_to_posts', source: 'p1' })
    ).toEqual({
      previous: null,
      replacesFile: null,
      supersedes: null
    })
    // the first one's grant is still its own
    expect(
      migrationLedger.propose('c', { id: 'c3', name: 'add_x', source: 'v2' }).replacesFile
    ).toBe(path)
  })

  it('names a pending proposal of the same name as superseded, so its call can be settled', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    expect(migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' }).supersedes).toBe(
      'a'
    )
  })

  it('grants a replace only for the file the replaced proposal wrote, with the source it wrote', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    migrationLedger.settle('c', 'a', 'written', path)
    expect(migrationLedger.mayReplace('c', path)).toBeNull() // nothing replaces it yet
    migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' })
    expect(migrationLedger.mayReplace('c', path)).toEqual({ source: 'v1' })
    expect(migrationLedger.mayReplace('other', path)).toBeNull()
    expect(
      migrationLedger.mayReplace('c', 'database/migrations/2026_01_01_000000_other.php')
    ).toBeNull()
  })

  it('withdraws a grant when the file is migrated after it was given', () => {
    migrationLedger.propose('c', { id: 'a', name: 'add_x', source: 'v1' })
    migrationLedger.settle('c', 'a', 'written', path)
    migrationLedger.propose('c', { id: 'b', name: 'add_x', source: 'v2' })
    migrationLedger.markPath(path, 'migrated')
    expect(migrationLedger.mayReplace('c', path)).toBeNull()
  })

  it('picks a restored thread back up: a written card stays the file a revision overwrites', () => {
    migrationLedger.restore('c', [
      { id: 'a', state: 'written', path, request: { name: 'add_x', source: 'v1' } },
      { id: 'b', state: 'expired', path: null, request: { name: 'add_y', source: 'y1' } }
    ])
    expect(migrationLedger.propose('c', { id: 'n', name: 'add_x', source: 'v2' })).toEqual({
      previous: 'v1',
      replacesFile: path,
      supersedes: null
    })
    // an expired card was never written: nothing to replace, nothing to diff
    expect(migrationLedger.propose('c', { id: 'm', name: 'add_y', source: 'y2' })).toEqual({
      previous: null,
      replacesFile: null,
      supersedes: null
    })
  })
})

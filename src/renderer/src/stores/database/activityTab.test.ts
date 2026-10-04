import { describe, it, expect, vi } from 'vitest'
import { newActivityTab } from './tabs'
import { loadActivity, cancelActivity, activityTables, BATCH } from './activityTab'

const ctx = { projectPath: '/p' }
const entry = (table: string, id: number, timestamp: string) => ({
  tableName: table,
  recordId: id,
  eventType: 'created' as const,
  timestamp
})

describe('activityTab', () => {
  it('loads five tables per call, in order, with a fresh runId each, and merges the entries newest first', async () => {
    const calls: { runId: string; tables: string[] }[] = []
    const batch = vi.fn(async (_p: string, req: { runId: string; tables: string[] }) => {
      calls.push({ runId: req.runId, tables: req.tables })
      return {
        entries: req.tables.map((t, i) => entry(t, i, `2026-10-05T10:0${i}:00Z`)),
        skipped: req.tables.includes('slow') ? [{ table: 'slow', reason: 'slow' as const }] : [],
        limited: req.tables.includes('big') ? ['big'] : []
      }
    })
    window.electronAPI = { databaseActivityBatch: batch, databaseCancel: vi.fn() } as never
    const tab = newActivityTab()
    const tables = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'slow', 'big']
    await loadActivity(ctx, tab, tables)
    expect(calls.map((c) => c.tables)).toEqual([
      tables.slice(0, 5),
      tables.slice(5, 10),
      tables.slice(10)
    ])
    expect(new Set(calls.map((c) => c.runId)).size).toBe(3)
    expect(tab.status).toBe('done')
    expect(tab.progress).toMatchObject({ done: 12, total: 12 })
    expect(tab.entries.length).toBe(12)
    expect(tab.entries[0].timestamp >= tab.entries[1].timestamp).toBe(true)
    expect(tab.skipped).toEqual([{ table: 'slow', reason: 'slow' }])
    expect(tab.limited).toEqual(['big'])
    expect(tab.runId).toBeNull()
  })

  it('cancel stops the next batch, keeps the entries, and kills the one in flight', async () => {
    let release!: (r: unknown) => void
    const cancel = vi.fn(async () => true)
    const batch = vi
      .fn()
      .mockResolvedValueOnce({ entries: [entry('a', 1, 't')], skipped: [], limited: [] })
      .mockImplementationOnce(() => new Promise((r) => (release = r)))
    window.electronAPI = { databaseActivityBatch: batch, databaseCancel: cancel } as never
    const tab = newActivityTab()
    const loading = loadActivity(ctx, tab, ['a', 'b', 'c', 'd', 'e', 'f'])
    await new Promise((r) => setTimeout(r, 0))
    expect(batch).toHaveBeenCalledTimes(2)
    const inFlight = tab.runId
    cancelActivity(tab)
    expect(tab.status).toBe('cancelled')
    expect(cancel).toHaveBeenCalledWith(inFlight)
    release({ entries: [entry('f', 9, 'late')], skipped: [], limited: [] })
    await loading
    expect(tab.entries.map((e) => e.tableName)).toEqual(['a'])
    expect(tab.status).toBe('cancelled')
  })

  it('a batch that throws marks its tables as errors and the run goes on; a second load while loading is ignored', async () => {
    const batch = vi
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce({ entries: [], skipped: [], limited: [] })
    window.electronAPI = { databaseActivityBatch: batch, databaseCancel: vi.fn() } as never
    const tab = newActivityTab()
    const tables = Array.from({ length: BATCH + 1 }, (_, i) => `t${i}`)
    const first = loadActivity(ctx, tab, tables)
    await loadActivity(ctx, tab, tables)
    await first
    expect(batch).toHaveBeenCalledTimes(2)
    expect(tab.skipped.map((s) => s.reason)).toEqual(Array(BATCH).fill('error'))
    expect(tab.skipped[0].message).toBe('boom')
    expect(tab.status).toBe('done')
  })

  it('picks the tables with a timestamp column and leaves the system tables out', () => {
    expect(
      activityTables([
        { name: 'users', timestamps: ['created_at', 'updated_at'] },
        { name: 'migrations', timestamps: ['created_at'] },
        { name: 'sessions', timestamps: ['updated_at'] },
        { name: 'cache' },
        { name: 'telescope_entries', timestamps: ['created_at'] },
        { name: 'orders', timestamps: ['updated_at'] }
      ])
    ).toEqual(['users', 'orders'])
  })
})

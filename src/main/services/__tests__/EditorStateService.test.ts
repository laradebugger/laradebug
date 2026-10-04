import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resetStores, seedStore } from './mocks/mockElectronStore'
import { EditorStateService } from '../EditorStateService'
import { DEFAULT_MOSAIC_LAYOUT, DEFAULT_DATABASE_LAYOUT } from '../../../shared/types'

vi.mock('electron-store', async () => ({
  default: (await import('./mocks/mockElectronStore')).MockElectronStore
}))

describe('EditorStateService layouts', () => {
  beforeEach(() => resetStores())

  it('round-trips a layout per project', () => {
    const service = new EditorStateService()
    const layout = {
      ...DEFAULT_MOSAIC_LAYOUT,
      split: 45,
      collapsed: { ...DEFAULT_MOSAIC_LAYOUT.collapsed, logs: true }
    }
    service.saveLayout('p1', layout)
    expect(service.getLayout('p1')).toEqual(layout)
    expect(service.getLayout('p2')).toBeNull()
  })

  it('returns the default layout for a malformed stored one', () => {
    const service = new EditorStateService()
    service.saveLayout('p1', { split: 45, collapsed: {}, sizes: { queries: NaN } } as never)
    expect(service.getLayout('p1')).toEqual(DEFAULT_MOSAIC_LAYOUT)
  })

  it('stores a database layout per project and returns the default for an invalid one', () => {
    const service = new EditorStateService()
    expect(service.getDatabaseLayout('p1')).toBeNull()
    service.saveDatabaseLayout('p1', { ...DEFAULT_DATABASE_LAYOUT, height: 42 })
    expect(service.getDatabaseLayout('p1')?.height).toBe(42)
    service.saveDatabaseLayout('p1', { view: 'nope' } as never)
    expect(service.getDatabaseLayout('p1')).toEqual(DEFAULT_DATABASE_LAYOUT)
  })
})

describe('EditorStateService run history', () => {
  beforeEach(() => resetStores())

  it('keeps runId and source on an entry and backfills old entries', () => {
    const service = new EditorStateService()
    service.addRunHistoryEntry('p1', {
      code: '1;',
      output: '1',
      outputFormat: 'plain',
      runId: 'run_a',
      source: { kind: 'assistant', code: '1;', model: 'sonnet' }
    })
    seedStore('editor-state', {
      editorState: {},
      layouts: {},
      runHistory: {
        p1: [
          { id: 'old', code: '2;', output: '2', outputFormat: 'plain', timestamp: 't' },
          ...service.getRunHistory('p1')
        ]
      }
    })
    const fresh = new EditorStateService()
    const [old, kept] = fresh.getRunHistory('p1')
    expect(old.runId).toMatch(/^run_/)
    expect(old.source).toEqual({ kind: 'user' })
    expect(kept.source).toEqual({ kind: 'assistant', code: '1;', model: 'sonnet' })
  })

  it('keeps the last 100 runs and bounds each output to 2,000 characters', () => {
    const service = new EditorStateService()
    for (let i = 0; i < 101; i++) {
      service.addRunHistoryEntry('p', {
        runId: `r${i}`,
        source: { kind: 'user' },
        code: `${i};`,
        output: 'x'.repeat(5000),
        outputFormat: 'plain'
      })
    }
    const history = service.getRunHistory('p')
    expect(history).toHaveLength(100)
    expect(history[0].code).toBe('100;')
    expect(history[0].output).toHaveLength(2000)
  })

  it('bounds the stored code to 20,000 characters and marks the entry as cut', () => {
    const service = new EditorStateService()
    service.addRunHistoryEntry('p', {
      runId: 'big',
      source: { kind: 'user' },
      code: 'x'.repeat(30000),
      output: '',
      outputFormat: 'plain'
    })
    service.addRunHistoryEntry('p', {
      runId: 'small',
      source: { kind: 'user' },
      code: '1;',
      output: '',
      outputFormat: 'plain'
    })
    const [small, big] = service.getRunHistory('p')
    expect(big.code).toHaveLength(20000)
    expect(big.codeCut).toBe(true)
    expect(small.codeCut).toBeUndefined()
  })
})

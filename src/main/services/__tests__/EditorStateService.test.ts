import { describe, it, expect, vi, beforeEach } from 'vitest'
import { resetStores } from './mocks/mockElectronStore'
import { EditorStateService } from '../EditorStateService'
import { DEFAULT_MOSAIC_LAYOUT } from '../../../shared/types'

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
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { useProjectDetail } from './useProjectDetail'

const api = {
  gitBranch: vi.fn(async () => 'main'),
  projectExists: vi.fn(async () => true),
  getRunHistory: vi.fn(async () => []),
  projectIcon: vi.fn(async () => null)
}
const p = (id: string) => ({ id, name: id, path: '/' + id, lastOpened: '' }) as never

describe('useProjectDetail', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Object.values(api).forEach((f) => f.mockClear())
    window.electronAPI = api as never
  })
  afterEach(() => vi.useRealTimers())

  it('holding ↓ through projects looks up only the one it stops on', async () => {
    const { detail, load } = useProjectDetail()
    void load(p('a'), true, 100)
    void load(p('b'), true, 100)
    const last = load(p('c'), true, 100)
    await vi.runAllTimersAsync()
    await last
    expect(api.gitBranch).toHaveBeenCalledTimes(1)
    expect(api.gitBranch).toHaveBeenCalledWith('/c')
    expect(detail.branch).toBe('main')
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useBreakGlassStore, formatLeft } from './breakGlassStore'

describe('breakGlassStore', () => {
  let changed: (c: { projectPath: string; until: number | null }) => void
  let logFailed: (m: string) => void
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 9, 5, 2, 0, 0))
    setActivePinia(createPinia())
    window.electronAPI = {
      breakGlassStatus: vi.fn(async () => ({ '/sites/deployer': Date.now() + 60_000 })),
      breakGlassStart: vi.fn(async () => Date.now() + 30 * 60_000),
      breakGlassExtend: vi.fn(async () => 0),
      breakGlassEnd: vi.fn(async () => {}),
      onBreakGlassChanged: vi.fn((cb) => ((changed = cb), () => {})),
      onBreakGlassLogFailed: vi.fn((cb) => ((logFailed = cb), () => {}))
    } as never
  })
  afterEach(() => vi.useRealTimers())

  it('loads what main holds, counts down each second, and follows main', async () => {
    const s = useBreakGlassStore()
    await s.ensureListeners()
    expect(s.left('/sites/deployer')).toBe(60)
    vi.advanceTimersByTime(1000)
    expect(s.left('/sites/deployer')).toBe(59)
    changed({ projectPath: '/sites/deployer', until: null })
    expect(s.left('/sites/deployer')).toBe(0)
    expect(s.left('/sites/shop')).toBe(0)
    logFailed('The break-glass log could not be written; the action itself ran')
  })

  it('formats the time left', () => {
    expect(formatLeft(23 * 60 + 41)).toBe('23:41')
    expect(formatLeft(5)).toBe('0:05')
  })
})

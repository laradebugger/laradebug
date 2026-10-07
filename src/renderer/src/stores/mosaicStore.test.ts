import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { DEFAULT_MOSAIC_LAYOUT } from '@shared/types'
import { useMosaicStore } from './mosaicStore'

describe('mosaicStore', () => {
  const api = { getLayout: vi.fn(), saveLayout: vi.fn() }
  beforeEach(() => {
    setActivePinia(createPinia())
    api.getLayout.mockReset().mockResolvedValue(null)
    api.saveLayout.mockReset().mockResolvedValue(undefined)
    window.electronAPI = api as unknown as typeof window.electronAPI
    vi.useFakeTimers()
  })

  it('starts every project from the defaults', () => {
    const store = useMosaicStore()
    expect(store.layout('p1')).toEqual(DEFAULT_MOSAIC_LAYOUT)
    expect(store.layout('p1')).not.toBe(DEFAULT_MOSAIC_LAYOUT)
  })

  it('moves weight between two neighbours only and never below 0.25', () => {
    const store = useMosaicStore()
    store.resize('p1', 'queries', 'requests', 0.5)
    expect(store.layout('p1').sizes).toEqual({ queries: 1.5, requests: 0.5, logs: 1, dumps: 1 })
    store.resize('p1', 'queries', 'requests', 5)
    expect(store.layout('p1').sizes.requests).toBe(0.25)
    expect(store.layout('p1').sizes.queries).toBe(1.75)
  })

  it('clamps the split to 20–80', () => {
    const store = useMosaicStore()
    store.setSplit('p1', 5)
    expect(store.layout('p1').split).toBe(20)
    store.setSplit('p1', 95)
    expect(store.layout('p1').split).toBe(80)
  })

  it('expands one panel at a time and reset clears it with the layout', () => {
    const store = useMosaicStore()
    store.toggleCollapsed('p1', 'logs')
    store.expand('queries')
    store.expand('logs')
    expect(store.expanded).toBe('logs')
    store.reset('p1')
    expect(store.expanded).toBeNull()
    expect(store.layout('p1')).toEqual(DEFAULT_MOSAIC_LAYOUT)
  })

  it('saves once, 300 ms after the last change', async () => {
    const store = useMosaicStore()
    store.toggleCollapsed('p1', 'logs')
    store.setSplit('p1', 50)
    expect(api.saveLayout).not.toHaveBeenCalled()
    vi.advanceTimersByTime(300)
    expect(api.saveLayout).toHaveBeenCalledTimes(1)
    expect(api.saveLayout).toHaveBeenCalledWith('p1', expect.objectContaining({ split: 50 }))
  })

  it('loads a stored layout and drops transient state on project switch', async () => {
    api.getLayout.mockResolvedValue({ ...DEFAULT_MOSAIC_LAYOUT, split: 42 })
    const store = useMosaicStore()
    store.expand('logs')
    store.setHover({ line: 1, block: 1 })
    await store.switchProject('p2')
    expect(store.expanded).toBeNull()
    expect(store.hover).toBeNull()
    expect(store.layout('p2').split).toBe(42)
  })

  it('records a trace with a timestamp and clears it', () => {
    const store = useMosaicStore()
    store.follow({ kind: 'block', index: 2 })
    expect(store.trace?.target).toEqual({ kind: 'block', index: 2 })
    expect(typeof store.trace?.at).toBe('number')
    store.clearTrace()
    expect(store.trace).toBeNull()
  })

  it('remembers that a capture panel had rows until clear-all or a project switch', async () => {
    const store = useMosaicStore()
    expect(store.captured).toBe(false)
    store.reportState('output', 'open')
    expect(store.captured).toBe(false) // Output is not the capture column
    store.reportState('logs', 'open')
    expect(store.captured).toBe(true)
    store.reportState('logs', 'empty')
    expect(store.captured).toBe(true) // a later run without logs keeps it
    store.forgetCaptures()
    expect(store.captured).toBe(false)
    store.reportState('dumps', 'collapsed')
    expect(store.captured).toBe(true)
    await store.switchProject('p2')
    expect(store.captured).toBe(false)
  })
})

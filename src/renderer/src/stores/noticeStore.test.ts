import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useNoticeStore, notify, PROJECT_SCOPES } from './noticeStore'

describe('noticeStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
  })

  it('shows a scoped notice in the line until its bar mounts, then moves it', () => {
    const s = useNoticeStore()
    const id = notify({ kind: 'error', message: 'Commit failed', scope: 'database' })
    expect(s.forLine.map((n) => n.id)).toEqual([id])
    expect(s.forScope('database').value).toBeNull()
    const release = s.claimScope('database')
    expect(s.forLine).toHaveLength(0)
    expect(s.forScope('database').value?.id).toBe(id)
    release()
    expect(s.forLine.map((n) => n.id)).toEqual([id])
  })

  it('auto-dismisses success and info after 4 s, keeps warning and error', () => {
    const s = useNoticeStore()
    // the line holds three; the warning and error go to mounted bars
    s.claimScope('logs')
    s.claimScope('editor')
    notify({ kind: 'success', message: 'Saved' })
    notify({ kind: 'info', message: 'FYI' })
    notify({ kind: 'warning', message: 'Hmm', scope: 'logs' })
    notify({ kind: 'error', message: 'No', scope: 'editor' })
    vi.advanceTimersByTime(3999)
    expect(s.notices).toHaveLength(4)
    vi.advanceTimersByTime(1)
    expect(s.notices.map((n) => n.kind)).toEqual(['warning', 'error'])
  })

  it('pauses on hover and restarts the full timeout on leave', () => {
    const s = useNoticeStore()
    const id = notify({ kind: 'success', message: 'Saved' })
    vi.advanceTimersByTime(3000)
    s.pause(id)
    vi.advanceTimersByTime(10000)
    expect(s.notices).toHaveLength(1)
    s.resume(id)
    vi.advanceTimersByTime(3999)
    expect(s.notices).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(s.notices).toHaveLength(0)
  })

  it('replaces a notice with the same id in place and restarts its timer', () => {
    const s = useNoticeStore()
    notify({ id: 'pail-start', kind: 'success', message: 'one' })
    vi.advanceTimersByTime(3500)
    notify({ id: 'pail-start', kind: 'success', message: 'two' })
    expect(s.notices).toHaveLength(1)
    expect(s.notices[0].message).toBe('two')
    vi.advanceTimersByTime(3500)
    expect(s.notices).toHaveLength(1)
    vi.advanceTimersByTime(500)
    expect(s.notices).toHaveLength(0)
  })

  it('keeps one notice per mounted scope and three in the line', () => {
    const s = useNoticeStore()
    s.claimScope('logs')
    notify({ kind: 'error', message: 'a', scope: 'logs' })
    notify({ kind: 'error', message: 'b', scope: 'logs' })
    expect(s.forScope('logs').value?.message).toBe('b')
    expect(s.notices.filter((n) => n.scope === 'logs')).toHaveLength(1)
    for (const m of ['1', '2', '3', '4']) notify({ kind: 'error', message: m })
    expect(s.forLine.map((n) => n.message)).toEqual(['4', '3', '2'])
  })

  it('knows every scope the panels mount', () => {
    const s = useNoticeStore()
    const scopes = [
      'editor',
      'output',
      'queries',
      'requests',
      'dumps',
      'logs',
      'database',
      'assistant',
      'sidebar'
    ] as const
    const releases = scopes.map((sc) => s.claimScope(sc))
    expect([...s.mountedScopes].sort()).toEqual([...scopes].sort())
    releases.forEach((r) => r())
  })

  it('dismiss removes a notice', () => {
    const s = useNoticeStore()
    const id = notify({ kind: 'error', message: 'x' })
    s.dismiss(id)
    expect(s.notices).toHaveLength(0)
  })
})

describe('noticeStore.clearScopes', () => {
  beforeEach(() => setActivePinia(createPinia()))
  it('drops the project panels’ notices and keeps the rest', () => {
    const n = useNoticeStore()
    n.notify({ kind: 'error', scope: 'database', message: 'db down' })
    n.notify({ kind: 'error', scope: 'preferences', message: 'kept' })
    n.notify({ kind: 'error', message: 'unscoped kept' })
    n.clearScopes(PROJECT_SCOPES)
    expect(n.notices.map((x) => x.message)).toEqual(['kept', 'unscoped kept'])
  })

  it('the top line drops passing notices before a persistent error', () => {
    const n = useNoticeStore()
    n.notify({ kind: 'error', message: 'Commit failed', action: { label: 'Retry', run: () => {} } })
    n.notify({ kind: 'success', message: 'one' })
    n.notify({ kind: 'success', message: 'two' })
    n.notify({ kind: 'success', message: 'three' })
    expect(n.notices.map((x) => x.message)).toContain('Commit failed')
    expect(n.notices).toHaveLength(3)
  })
})

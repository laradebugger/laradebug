import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useProjectInfo } from './useProjectInfo'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'

describe('useProjectInfo', () => {
  const projectInfo = vi.fn()
  beforeEach(() => {
    setActivePinia(createPinia())
    projectInfo.mockReset()
    window.electronAPI = new Proxy(
      { projectInfo },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'A', path: '/a' }] as never
    projects.activeProjectId = 'p1'
    useSessionStore().setActiveProject('p1')
  })

  it('drops a reply that a newer request has overtaken', async () => {
    let resolveSlow!: (v: unknown) => void
    projectInfo
      .mockImplementationOnce(() => new Promise((r) => (resolveSlow = r))) // the remote, slow
      .mockResolvedValueOnce({ php: '8.4', laravel: '12', connection: 'sqlite', database: 'local' })
    const { refresh } = useProjectInfo()
    const slow = refresh('p1')
    const fast = refresh('p1')
    await fast
    expect(useSessionStore().activeSession?.projectInfo?.database).toBe('local')
    resolveSlow({ php: '8.3', laravel: '11', connection: 'mysql', database: 'remote' })
    await slow
    expect(useSessionStore().activeSession?.projectInfo?.database).toBe('local')
    expect(useSessionStore().activeSession?.projectInfoState).toBe('ready')
  })
})

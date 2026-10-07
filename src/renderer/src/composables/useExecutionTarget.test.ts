import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useExecutionTarget } from './useExecutionTarget'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'

const ssh = { id: 'r1', label: 'staging', host: 'h', user: 'u' }

describe('useExecutionTarget', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = new Proxy({}, { get: () => () => Promise.resolve() }) as never
    const projects = useProjectStore()
    projects.projects = [
      { id: 'a', name: 'a', path: '/a', lastOpened: '', sshConfigs: [ssh] },
      { id: 'b', name: 'b', path: '/b', lastOpened: '', sshConfigs: [ssh] }
    ] as never
    projects.activeProjectId = 'a'
    useSessionStore().setActiveProject('a')
  })

  it('a remote confirmation left open in one project never shows or applies in another', () => {
    const t = useExecutionTarget()
    t.select('r1')
    expect(t.pendingConfig.value?.id).toBe('r1')
    useProjectStore().activeProjectId = 'b'
    useSessionStore().setActiveProject('b')
    expect(t.pendingConfig.value).toBeNull()
    t.confirmPending()
    expect(useSessionStore().activeSession?.executionTarget ?? 'local').toBe('local')
    useProjectStore().activeProjectId = 'a'
    useSessionStore().setActiveProject('a')
    expect(t.pendingConfig.value).toBeNull()
  })
})

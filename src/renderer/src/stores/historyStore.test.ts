import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useHistoryStore } from './historyStore'
import { useFileStore } from './fileStore'
import { useSessionStore } from './sessionStore'

describe('historyStore.loadIntoEditor', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = new Proxy({}, { get: () => () => Promise.resolve() }) as never
  })

  it('leaves a file tab for the Tinker editor before putting the code there', () => {
    const files = useFileStore()
    files.activeFileId = 'file-1' as never
    useSessionStore().setActiveProject('p1')
    useHistoryStore().loadIntoEditor('p1', 'User::count();')
    expect(files.activeFileId).toBeNull()
    expect(useSessionStore().getSession('p1')?.code).toBe('User::count();')
  })
})

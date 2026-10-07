import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import { useNoticeStore } from './noticeStore'
import { useSessionStore } from './sessionStore'
import { useHistoryStore } from './historyStore'
import { useProjectStore } from './projectStore'
import { useFileStore } from './fileStore'
import { useConfirm } from '../composables/useConfirm'
import type { Project } from '@shared/types'

const api = {
  selectDirectory: vi.fn(),
  validateProject: vi.fn(),
  addProject: vi.fn(),
  readFile: vi.fn(),
  markProjectOpened: vi.fn(),
  setProjectVersions: vi.fn(),
  projectExists: vi.fn()
}
const shop: Project = {
  id: 'id-shop',
  name: 'Shop',
  path: '/sites/shop',
  lastOpened: '2026-01-01T00:00:00.000Z',
  docker: { executionMode: 'sail' }
}
const blog: Project = {
  id: 'id-blog',
  name: 'Blog',
  path: '/sites/blog',
  lastOpened: '2026-01-02T00:00:00.000Z'
}

describe('projectStore.selectProject', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.validateProject.mockResolvedValue({
      valid: true,
      errors: [],
      projectInfo: { name: 'Shop' }
    })
  })

  it('activates the existing entry when the chosen folder is already listed', async () => {
    const store = useProjectStore()
    store.projects = [shop]
    api.selectDirectory.mockResolvedValue('/sites/shop')
    api.addProject.mockResolvedValue(shop)

    await store.selectProject()

    expect(store.projects).toHaveLength(1)
    expect(store.activeProjectId).toBe('id-shop')
    expect(store.activeProject?.docker).toEqual({ executionMode: 'sail' })
  })

  it('adds a new folder to the front of the list and activates it', async () => {
    const store = useProjectStore()
    store.projects = [shop]
    api.selectDirectory.mockResolvedValue('/sites/blog')
    api.addProject.mockResolvedValue(blog)

    await store.selectProject()

    expect(store.projects.map((p) => p.id)).toEqual(['id-blog', 'id-shop'])
    expect(store.activeProjectId).toBe('id-blog')
  })

  it('closes the open file tabs of the previous project', async () => {
    const store = useProjectStore()
    const fileStore = useFileStore()
    store.projects = [shop]
    store.activeProjectId = 'id-shop'
    api.readFile.mockResolvedValue({ content: '<?php', encoding: 'utf-8', size: 5, editable: true })
    await fileStore.openFile('/sites/shop/routes/web.php')
    api.selectDirectory.mockResolvedValue('/sites/blog')
    api.addProject.mockResolvedValue(blog)

    await store.selectProject()

    expect(fileStore.openFiles).toHaveLength(0)
    expect(store.activeProjectId).toBe('id-blog')
  })

  it('stays on the current project when the user keeps unsaved changes', async () => {
    const store = useProjectStore()
    const fileStore = useFileStore()
    store.projects = [shop]
    store.activeProjectId = 'id-shop'
    api.readFile.mockResolvedValue({ content: '<?php', encoding: 'utf-8', size: 5, editable: true })
    await fileStore.openFile('/sites/shop/routes/web.php')
    fileStore.updateFileContent(fileStore.activeFileId!, '<?php // edited')
    api.selectDirectory.mockResolvedValue('/sites/blog')
    api.addProject.mockResolvedValue(blog)
    const { current, answer } = useConfirm()

    const selecting = store.selectProject()
    await vi.waitFor(() => expect(current.value).not.toBeNull())
    answer(false)
    await selecting

    expect(store.activeProjectId).toBe('id-shop')
    expect(fileStore.openFiles).toHaveLength(1)
  })
})

describe('projectStore.updateDocker', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('keeps the fields it did not touch, and removes one set to undefined', async () => {
    const updateProjectDocker = vi.fn(async () => {})
    window.electronAPI = { updateProjectDocker } as never
    const s = useProjectStore()
    s.projects = [
      {
        ...shop,
        docker: { executionMode: 'docker', containerName: 'app', localPhpPath: '/x' }
      }
    ]
    await s.updateDocker('id-shop', { dbHost: 'mysql' })
    expect(updateProjectDocker).toHaveBeenLastCalledWith('id-shop', {
      executionMode: 'docker',
      containerName: 'app',
      localPhpPath: '/x',
      dbHost: 'mysql'
    })
    expect(s.projects[0].docker?.dbHost).toBe('mysql')
    await s.updateDocker('id-shop', { dbHost: undefined })
    expect(updateProjectDocker).toHaveBeenLastCalledWith('id-shop', {
      executionMode: 'docker',
      containerName: 'app',
      localPhpPath: '/x'
    })
    expect('dbHost' in (s.projects[0].docker ?? {})).toBe(false)
  })
})

describe('projectStore.openProject, addFolder, recordVersions', () => {
  const proj = (id: string): Project => ({
    id,
    name: id,
    path: '/' + id,
    lastOpened: '2026-01-01T00:00:00.000Z'
  })
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
    api.markProjectOpened.mockResolvedValue('2026-10-05T10:00:00.000Z')
    api.setProjectVersions.mockResolvedValue(undefined)
    api.projectExists.mockResolvedValue(true)
  })

  it('openProject asks about unsaved tabs and stays when told no', async () => {
    const files = useFileStore()
    vi.spyOn(files, 'confirmDiscardChanges').mockResolvedValue(false)
    const s = useProjectStore()
    s.projects = [proj('a'), proj('b')]
    s.activeProjectId = 'a'
    expect(await s.openProject('b')).toBe(false)
    expect(s.activeProjectId).toBe('a')
    expect(api.markProjectOpened).not.toHaveBeenCalled()
  })

  it('openProject resets the files, switches, and stamps lastOpened', async () => {
    const files = useFileStore()
    vi.spyOn(files, 'confirmDiscardChanges').mockResolvedValue(true)
    const reset = vi.spyOn(files, 'reset')
    const s = useProjectStore()
    s.projects = [proj('a'), proj('b')]
    s.activeProjectId = null
    expect(await s.openProject('b')).toBe(true)
    expect(reset).toHaveBeenCalled()
    expect(s.activeProjectId).toBe('b')
    await flushPromises()
    expect(s.projects.find((p) => p.id === 'b')?.lastOpened).toBe('2026-10-05T10:00:00.000Z')
  })

  it('openProject refuses a project whose folder is gone, stays, and says so', async () => {
    api.projectExists.mockResolvedValue(false)
    const files = useFileStore()
    const confirm = vi.spyOn(files, 'confirmDiscardChanges').mockResolvedValue(true)
    const s = useProjectStore()
    s.projects = [proj('a'), proj('b')]
    s.activeProjectId = 'a'
    expect(await s.openProject('b')).toBe(false)
    expect(s.activeProjectId).toBe('a')
    expect(confirm).not.toHaveBeenCalled()
    expect(api.markProjectOpened).not.toHaveBeenCalled()
    expect(useNoticeStore().notices.map((n) => n.message)).toContain('Folder not found: /b')
  })

  it('closing the project leaves no session or history of it behind', async () => {
    const s = useProjectStore()
    s.projects = [proj('a')]
    s.activeProjectId = 'a'
    const session = useSessionStore()
    session.setActiveProject('a')
    const history = useHistoryStore()
    history.entries = [{ id: 'h1' }] as never
    s.clearActiveProject()
    expect(session.activeSession).toBeNull()
    expect(history.entries).toEqual([])
  })

  it('a failing folder check or picker says so instead of failing silently', async () => {
    api.validateProject.mockRejectedValueOnce(new Error('EACCES'))
    expect(await useProjectStore().addFolder('/x')).toBe(false)
    expect(useNoticeStore().notices.at(-1)?.message).toBe('Could not add the folder: EACCES')
    api.selectDirectory.mockRejectedValueOnce(new Error('dialog failed'))
    await useProjectStore().selectProject()
    expect(useNoticeStore().notices.at(-1)?.message).toBe('Could not add the folder: dialog failed')
  })

  it('addFolder refuses a folder without artisan and says why', async () => {
    api.validateProject.mockResolvedValue({ valid: false, errors: ['No artisan file'] })
    expect(await useProjectStore().addFolder('/x')).toBe(false)
    expect(api.addProject).not.toHaveBeenCalled()
    expect(useNoticeStore().notices.at(-1)?.message).toContain('No artisan file')
  })

  it('addFolder adds a valid folder and opens it', async () => {
    api.validateProject.mockResolvedValue({ valid: true, errors: [], projectInfo: { name: 'x' } })
    api.addProject.mockResolvedValue(proj('x'))
    const s = useProjectStore()
    expect(await s.addFolder('/x')).toBe(true)
    expect(s.activeProjectId).toBe('x')
  })

  it('recordVersions patches the project and saves them', () => {
    const s = useProjectStore()
    s.projects = [proj('a')]
    s.recordVersions('a', '8.4.2', '12.42.0')
    expect(s.projects[0]).toMatchObject({ phpVersion: '8.4.2', laravelVersion: '12.42.0' })
    expect(api.setProjectVersions).toHaveBeenCalledWith('a', { php: '8.4.2', laravel: '12.42.0' })
  })
})

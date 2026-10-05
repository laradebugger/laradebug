import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useProjectStore } from './projectStore'
import { useFileStore } from './fileStore'
import { useConfirm } from '../composables/useConfirm'
import type { Project } from '@shared/types'

const api = {
  selectDirectory: vi.fn(),
  validateProject: vi.fn(),
  addProject: vi.fn(),
  readFile: vi.fn()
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

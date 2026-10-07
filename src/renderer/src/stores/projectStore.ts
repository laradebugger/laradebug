import { defineStore } from 'pinia'
import { notify } from './noticeStore'
import { ref, computed } from 'vue'
import type { DockerSettings, Project, ProductionSettings } from '@shared/types'
import { useFileStore } from './fileStore'
import { useSessionStore } from './sessionStore'
import { useHistoryStore } from './historyStore'

export type { Project }

export const useProjectStore = defineStore('project', () => {
  const projects = ref<Project[]>([])
  const activeProjectId = ref<string | null>(null)
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const activeProject = computed(() => {
    return projects.value.find((p) => p.id === activeProjectId.value) || null
  })

  async function loadProjects() {
    isLoading.value = true
    error.value = null

    try {
      const list = await window.electronAPI.getRecentProjects()
      projects.value = Array.isArray(list) ? list : []
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load projects'
      console.error('Failed to load projects:', e)
    } finally {
      isLoading.value = false
    }
  }

  /** The one way a project is opened: asks about unsaved tabs, then switches and stamps lastOpened */
  async function openProject(id: string): Promise<boolean> {
    const project = projects.value.find((p) => p.id === id)
    if (!project) return false
    // A folder that was moved or deleted is never opened; a failed check does not block
    const exists = await Promise.resolve()
      .then(() => window.electronAPI.projectExists(id))
      .catch(() => true)
    if (exists === false) {
      notify({ kind: 'error', message: `Folder not found: ${project.path}` })
      return false
    }
    if (id !== activeProjectId.value) {
      const fileStore = useFileStore()
      if (!(await fileStore.confirmDiscardChanges('switch project'))) return false
      fileStore.reset()
      activeProjectId.value = id
    }
    window.electronAPI
      .markProjectOpened(id)
      .then((at) => (project.lastOpened = at))
      .catch(() => {})
    return true
  }

  /** A folder chosen or dropped: validated, added (or found again), opened */
  async function addFolder(path: string): Promise<boolean> {
    try {
      return await addValidated(path)
    } catch (e) {
      notify({ kind: 'error', message: `Could not add the folder: ${reason(e)}` })
      return false
    }
  }
  const reason = (e: unknown) =>
    (e instanceof Error ? e.message : String(e)).replace(
      /^Error invoking remote method '[^']+': (Error: )?/,
      ''
    )
  async function addValidated(path: string): Promise<boolean> {
    const validation = await window.electronAPI.validateProject(path)
    if (!validation.valid) {
      error.value = validation.errors.join('\n')
      notify({ kind: 'error', message: `Not a Laravel project: ${validation.errors.join(', ')}` })
      return false
    }
    // Main keeps the existing entry (same id, Docker/SSH settings) when the folder is already listed
    const saved = await window.electronAPI.addProject({
      id: crypto.randomUUID(),
      name: validation.projectInfo?.name || path.split('/').pop() || 'Unknown',
      path,
      laravelVersion: validation.projectInfo?.laravelVersion,
      phpVersion: validation.projectInfo?.phpVersion,
      lastOpened: new Date().toISOString()
    })
    const index = projects.value.findIndex((p) => p.id === saved.id)
    if (index >= 0) projects.value[index] = saved
    else projects.value.unshift(saved)
    return openProject(saved.id)
  }

  async function selectProject(): Promise<void> {
    try {
      const path = await window.electronAPI.selectDirectory()
      if (path) await addFolder(path)
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to add project'
      notify({ kind: 'error', message: `Could not add the folder: ${reason(e)}` })
    }
  }

  /** What a project info read found, kept on the project for when it is closed */
  function recordVersions(id: string, php?: string, laravel?: string): void {
    const project = projects.value.find((p) => p.id === id)
    if (!project || (!php && !laravel)) return
    if (php) project.phpVersion = php
    if (laravel) project.laravelVersion = laravel
    // Keeping them is a nicety: a failed write never fails the info read that found them
    try {
      void window.electronAPI.setProjectVersions(id, { php, laravel }).catch(() => {})
    } catch {
      // no versions kept
    }
  }

  function setActiveProject(project: Project) {
    activeProjectId.value = project.id
  }

  // Back to the welcome page: the status bar, History and the commands follow the session, so it
  // stops pointing at the project that was open (its session itself is kept for when it reopens)
  function clearActiveProject() {
    activeProjectId.value = null
    useSessionStore().activeProjectId = null
    useHistoryStore().entries = []
  }

  /** The production switches: shown at once, saved on the project */
  async function setProduction(id: string, production: ProductionSettings): Promise<void> {
    const project = projects.value.find((p) => p.id === id)
    if (!project) return
    const next = { treatAs: production.treatAs, allowWrites: production.allowWrites }
    project.production = next
    try {
      await window.electronAPI.updateProjectProduction(id, { ...next })
    } catch (e) {
      notify({
        kind: 'error',
        message: `The production setting was not saved: ${e instanceof Error ? e.message : String(e)}`
      })
    }
  }

  /**
   * The project's environment and database fields, as a patch merged into what is stored: no page
   * writes the whole object, so none drops another's fields. A field set to undefined is removed
   */
  async function updateDocker(id: string, patch: Partial<DockerSettings>): Promise<void> {
    const project = projects.value.find((p) => p.id === id)
    if (!project) return
    const next: Record<string, unknown> = { executionMode: 'local', ...(project.docker ?? {}) }
    for (const [key, value] of Object.entries(patch)) {
      if (value === undefined) delete next[key]
      else next[key] = value
    }
    const plain = JSON.parse(JSON.stringify(next)) as DockerSettings
    await window.electronAPI.updateProjectDocker(id, plain)
    project.docker = plain
  }

  async function removeProject(id: string) {
    try {
      await window.electronAPI.removeProject(id)
      projects.value = projects.value.filter((p) => p.id !== id)

      if (activeProjectId.value === id) {
        activeProjectId.value = projects.value[0]?.id || null
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to remove project'
      // The caller says so to the user; the project stays in the list
      throw e
    }
  }

  return {
    projects,
    activeProject,
    activeProjectId,
    isLoading,
    error,
    loadProjects,
    selectProject,
    openProject,
    addFolder,
    recordVersions,
    setActiveProject,
    clearActiveProject,
    setProduction,
    updateDocker,
    removeProject
  }
})

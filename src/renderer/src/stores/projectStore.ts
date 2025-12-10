import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface Project {
  id: string
  name: string
  path: string
  laravelVersion?: string
  phpVersion?: string
  lastOpened: string
}

export const useProjectStore = defineStore('project', () => {
  const projects = ref<Project[]>([])
  const activeProjectId = ref<string | null>(null)
  const isLoading = ref(false)
  const error = ref<string | null>(null)

  const activeProject = computed(() => {
    return projects.value.find(p => p.id === activeProjectId.value) || null
  })

  async function loadProjects() {
    isLoading.value = true
    error.value = null

    try {
      projects.value = await window.electronAPI.getRecentProjects()
      // Auto-select first project for testing
      if (projects.value.length > 0 && !activeProjectId.value) {
        activeProjectId.value = projects.value[0].id
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load projects'
      console.error('Failed to load projects:', e)
    } finally {
      isLoading.value = false
    }
  }

  async function selectProject() {
    try {
      const path = await window.electronAPI.selectDirectory()

      if (!path) return

      // Validate the project
      const validation = await window.electronAPI.validateProject(path)

      if (!validation.valid) {
        error.value = validation.errors.join('\n')
        alert(`Invalid Laravel project:\n${validation.errors.join('\n')}`)
        return
      }

      // Create project entry
      const project: Project = {
        id: crypto.randomUUID(),
        name: validation.projectInfo?.name || path.split('/').pop() || 'Unknown',
        path,
        laravelVersion: validation.projectInfo?.laravelVersion,
        phpVersion: validation.projectInfo?.phpVersion,
        lastOpened: new Date().toISOString()
      }

      // Add to store and set as active
      await window.electronAPI.addProject(project)
      projects.value.unshift(project)
      activeProjectId.value = project.id
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to add project'
      console.error('Failed to select project:', e)
    }
  }

  function setActiveProject(project: Project) {
    activeProjectId.value = project.id
  }

  async function removeProject(id: string) {
    try {
      await window.electronAPI.removeProject(id)
      projects.value = projects.value.filter(p => p.id !== id)

      if (activeProjectId.value === id) {
        activeProjectId.value = projects.value[0]?.id || null
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to remove project'
      console.error('Failed to remove project:', e)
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
    setActiveProject,
    removeProject
  }
})

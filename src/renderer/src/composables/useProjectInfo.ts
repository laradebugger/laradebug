import { toRaw } from 'vue'
import { useSessionStore } from '../stores/sessionStore'
import { useProjectStore } from '../stores/projectStore'
import { useTinker } from './useTinker'

// Asks main what the project runs on; one call per session start or target change, failures silent
export function useProjectInfo() {
  const sessionStore = useSessionStore()
  const projectStore = useProjectStore()
  const { resolveSshSettings } = useTinker()

  async function refresh(projectId: string): Promise<void> {
    const project = projectStore.projects.find((p) => p.id === projectId)
    if (!project) return
    sessionStore.setProjectInfo(projectId, null, 'loading')
    try {
      const ssh = resolveSshSettings(projectId)
      const info = await window.electronAPI.projectInfo(project.path, ssh ? toRaw(ssh) : undefined)
      sessionStore.setProjectInfo(projectId, info, 'ready')
    } catch {
      sessionStore.setProjectInfo(projectId, null, 'failed')
    }
  }

  return { refresh }
}

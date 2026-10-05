import { toRaw } from 'vue'
import { useSessionStore } from '../stores/sessionStore'
import { useProjectStore } from '../stores/projectStore'
import { useTinker } from './useTinker'

// The newest request per project wins: a slow answer from the previous target must not land after a faster one
const latest = new Map<string, number>()

// Asks main what the project runs on; one call per session start or target change, failures silent
export function useProjectInfo() {
  const sessionStore = useSessionStore()
  const projectStore = useProjectStore()
  const { resolveSshSettings } = useTinker()

  async function refresh(projectId: string): Promise<void> {
    const project = projectStore.projects.find((p) => p.id === projectId)
    if (!project) return
    const token = (latest.get(projectId) ?? 0) + 1
    latest.set(projectId, token)
    sessionStore.setProjectInfo(projectId, null, 'loading')
    try {
      const ssh = resolveSshSettings(projectId)
      const info = await window.electronAPI.projectInfo(project.path, ssh ? toRaw(ssh) : undefined)
      if (latest.get(projectId) !== token) return
      sessionStore.setProjectInfo(projectId, info, 'ready')
      if (!ssh) projectStore.recordVersions(projectId, info.php, info.laravel)
    } catch {
      if (latest.get(projectId) !== token) return
      sessionStore.setProjectInfo(projectId, null, 'failed')
    }
  }

  return { refresh }
}

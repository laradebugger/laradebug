import { computed, type ComputedRef } from 'vue'
import { assessEnvironment, type EnvironmentAssessment } from '@shared/environment'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'

/**
 * Where the active project runs, for the badges: from the project info (APP_ENV, the default
 * connection), the execution target and the project's switch. Null until the info is in. Main
 * decides the write gate itself, for the connection the drawer uses.
 */
export function useEnvironment(): ComputedRef<EnvironmentAssessment | null> {
  const projectStore = useProjectStore()
  const sessionStore = useSessionStore()
  return computed(() => {
    const session = sessionStore.activeSession
    const project = projectStore.activeProject
    if (!session || !project) return null
    const info = session.projectInfo
    if (!info && session.projectInfoState !== 'failed') return null
    const ssh = project.sshConfigs?.find((c) => c.id === session.executionTarget)
    return assessEnvironment({
      appEnv: info?.environment || null,
      host: info?.host || null,
      database: info?.database || null,
      sshEnvironment: ssh?.environment ?? null,
      treatAsProduction: !!project.production?.treatAs
    })
  })
}

import { computed, ref } from 'vue'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'

// Remotes confirmed once this app session; the same set wherever the target is chosen from
const confirmedRemoteIds = new Set<string>()
const pendingRemoteTarget = ref<string | null>(null)

/** The execution target of the active project: Local or one of its SSH configs, confirmed once per remote. */
export function useExecutionTarget() {
  const projectStore = useProjectStore()
  const sessionStore = useSessionStore()

  const target = computed(() => sessionStore.activeSession?.executionTarget ?? 'local')
  const isRemote = computed(() => target.value !== 'local')
  const activeSshConfig = computed(() =>
    projectStore.activeProject?.sshConfigs?.find((c) => c.id === target.value)
  )
  const pendingConfig = computed(() =>
    pendingRemoteTarget.value
      ? (projectStore.activeProject?.sshConfigs?.find((c) => c.id === pendingRemoteTarget.value) ??
        null)
      : null
  )

  function apply(id: string): void {
    const session = sessionStore.activeSession
    if (session) sessionStore.setExecutionTarget(session.projectId, id)
  }
  function select(id: string): void {
    if (id !== 'local' && !confirmedRemoteIds.has(id)) {
      pendingRemoteTarget.value = id
      return
    }
    apply(id)
  }
  function confirmPending(): void {
    const id = pendingRemoteTarget.value
    pendingRemoteTarget.value = null
    if (!id) return
    confirmedRemoteIds.add(id)
    apply(id)
  }
  function cancelPending(): void {
    pendingRemoteTarget.value = null
  }

  return { target, isRemote, activeSshConfig, pendingConfig, select, confirmPending, cancelPending }
}

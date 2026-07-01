import { ref, onMounted, onUnmounted, toRaw, type Ref } from 'vue'
import { usePailStore } from '../stores/pailStore'
import { useSessionStore } from '../stores/sessionStore'
import { useProjectStore } from '../stores/projectStore'
import type { PailLogEntry } from '../stores/pailStore'

export function usePail(projectPath: Ref<string | undefined> | (() => string | undefined)) {
  const pailStore = usePailStore()
  const sessionStore = useSessionStore()
  const projectStore = useProjectStore()
  const error = ref<string | null>(null)

  let cleanupLogListener: (() => void) | null = null
  let cleanupStoppedListener: (() => void) | null = null
  let cleanupErrorListener: (() => void) | null = null

  function getProjectPath(): string | undefined {
    if (typeof projectPath === 'function') {
      return projectPath()
    }
    return projectPath.value
  }

  function resolveSshSettings() {
    const project = projectStore.activeProject
    if (!project) return undefined

    // Find the active session's execution target
    const session = sessionStore.getSession(project.id)
    if (!session || session.executionTarget === 'local') return undefined

    const sshConfig = project.sshConfigs?.find((c) => c.id === session.executionTarget)
    return sshConfig ? toRaw(sshConfig) : undefined
  }

  async function start(): Promise<boolean> {
    const path = getProjectPath()
    if (!path) {
      error.value = 'No project path provided'
      return false
    }

    try {
      error.value = null

      // Clear logs if clearOnRun is enabled
      if (pailStore.clearOnRun) {
        pailStore.clearLogs()
      }

      const sshSettings = resolveSshSettings()
      const result = await window.electronAPI.pailStart(path, sshSettings)

      if (result.success) {
        pailStore.clearError()
        pailStore.setRunning(true)
        setupEventListeners()
        return true
      } else {
        error.value = result.error || 'Failed to start Pail'
        pailStore.setError(error.value)
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start Pail'
      pailStore.setError(error.value)
      return false
    }
  }

  async function stop(): Promise<boolean> {
    const path = getProjectPath()
    if (!path) {
      return true
    }

    try {
      error.value = null
      const result = await window.electronAPI.pailStop(path)

      if (result.success) {
        pailStore.setRunning(false)
        return true
      } else {
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to stop Pail'
      return false
    }
  }

  async function toggle(): Promise<boolean> {
    if (pailStore.isEnabled) {
      pailStore.setEnabled(false)
      if (pailStore.isRunning) {
        await stop()
      }
      pailStore.setPanelVisible(false)
      return true
    } else {
      pailStore.setEnabled(true)
      pailStore.setPanelVisible(true)
      return true
    }
  }

  function setupEventListeners() {
    if (cleanupLogListener) return

    cleanupLogListener = window.electronAPI.onPailLog(
      (eventProjectPath: string, entry: PailLogEntry) => {
        const currentPath = getProjectPath()
        if (currentPath === eventProjectPath) {
          pailStore.addLog(entry)
        }
      }
    )

    cleanupStoppedListener = window.electronAPI.onPailStopped((eventProjectPath: string) => {
      const currentPath = getProjectPath()
      if (currentPath === eventProjectPath) {
        pailStore.setRunning(false)
      }
    })

    cleanupErrorListener = window.electronAPI.onPailError(
      (eventProjectPath: string, message: string) => {
        const currentPath = getProjectPath()
        if (currentPath === eventProjectPath) {
          error.value = message
          pailStore.setError(message)
          pailStore.setRunning(false)
        }
      }
    )
  }

  function cleanupEventListeners() {
    if (cleanupLogListener) {
      cleanupLogListener()
      cleanupLogListener = null
    }
    if (cleanupStoppedListener) {
      cleanupStoppedListener()
      cleanupStoppedListener = null
    }
    if (cleanupErrorListener) {
      cleanupErrorListener()
      cleanupErrorListener = null
    }
  }

  async function checkStatus() {
    const path = getProjectPath()
    if (!path) return

    try {
      const status = await window.electronAPI.pailStatus(path)
      pailStore.setRunning(status.isRunning)

      if (status.isRunning) {
        setupEventListeners()
      }
    } catch (e) {
      console.error('Failed to check Pail status:', e)
    }
  }

  onMounted(() => {
    // Set up listeners on mount for incoming logs
    setupEventListeners()
    checkStatus()
  })

  onUnmounted(() => {
    cleanupEventListeners()
  })

  return {
    error,
    start,
    stop,
    toggle,
    checkStatus
  }
}

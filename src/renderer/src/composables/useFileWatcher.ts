import { ref, onMounted, onUnmounted, watch, type Ref } from 'vue'
import { useFileStore } from '../stores/fileStore'
import type { FileWatchEvent, GitStatus } from '@shared/types'

export function useFileWatcher(projectPath: Ref<string | undefined> | (() => string | undefined)) {
  const fileStore = useFileStore()
  const error = ref<string | null>(null)

  let cleanupFileChangeListener: (() => void) | null = null
  let cleanupErrorListener: (() => void) | null = null
  let cleanupGitStatusListener: (() => void) | null = null

  function getProjectPath(): string | undefined {
    if (typeof projectPath === 'function') {
      return projectPath()
    }
    return projectPath.value
  }

  async function startWatching(): Promise<boolean> {
    const path = getProjectPath()
    if (!path) {
      error.value = 'No project path provided'
      return false
    }

    try {
      error.value = null

      // Start file watcher
      const watcherResult = await window.electronAPI.watcherStart(path)
      if (!watcherResult.success) {
        error.value = watcherResult.error || 'Failed to start file watcher'
        return false
      }

      // Initialize git service
      const gitStatus = await window.electronAPI.gitInitialize(path)
      fileStore.updateGitStatus(gitStatus)

      fileStore.setWatching(true)
      setupEventListeners()
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start watching'
      return false
    }
  }

  async function stopWatching(): Promise<boolean> {
    const path = getProjectPath()
    if (!path) return true

    try {
      error.value = null
      await window.electronAPI.watcherStop(path)
      await window.electronAPI.gitCleanup(path)

      fileStore.setWatching(false)
      cleanupEventListeners()
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to stop watching'
      return false
    }
  }

  async function refreshGitStatus(): Promise<void> {
    const path = getProjectPath()
    if (!path) return

    try {
      const status = await window.electronAPI.gitRefreshStatus(path)
      fileStore.updateGitStatus(status)
    } catch (e) {
      console.error('Failed to refresh git status:', e)
    }
  }

  function setupEventListeners(): void {
    const path = getProjectPath()
    if (!path) return

    // File change events
    if (!cleanupFileChangeListener) {
      cleanupFileChangeListener = window.electronAPI.onWatcherFileChange(
        (eventProjectPath: string, event: FileWatchEvent) => {
          if (eventProjectPath === path) {
            fileStore.handleFileChange(event)
          }
        }
      )
    }

    // Watcher error events
    if (!cleanupErrorListener) {
      cleanupErrorListener = window.electronAPI.onWatcherError(
        (eventProjectPath: string, errorMsg: string) => {
          if (eventProjectPath === path) {
            error.value = errorMsg
          }
        }
      )
    }

    // Git status change events
    if (!cleanupGitStatusListener) {
      cleanupGitStatusListener = window.electronAPI.onGitStatusChanged(
        (eventProjectPath: string, status: GitStatus) => {
          if (eventProjectPath === path) {
            fileStore.updateGitStatus(status)
          }
        }
      )
    }
  }

  function cleanupEventListeners(): void {
    if (cleanupFileChangeListener) {
      cleanupFileChangeListener()
      cleanupFileChangeListener = null
    }
    if (cleanupErrorListener) {
      cleanupErrorListener()
      cleanupErrorListener = null
    }
    if (cleanupGitStatusListener) {
      cleanupGitStatusListener()
      cleanupGitStatusListener = null
    }
  }

  // Auto-start watching when project changes
  watch(
    () => getProjectPath(),
    async (newPath, oldPath) => {
      if (oldPath) {
        await stopWatching()
      }
      if (newPath) {
        await startWatching()
      }
    }
  )

  onMounted(() => {
    const path = getProjectPath()
    if (path) {
      startWatching()
    }
  })

  onUnmounted(() => {
    stopWatching()
    cleanupEventListeners()
  })

  return {
    error,
    startWatching,
    stopWatching,
    refreshGitStatus
  }
}

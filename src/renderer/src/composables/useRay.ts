import { ref, onMounted, onUnmounted } from 'vue'
import { useRayStore } from '../stores/rayStore'

export function useRay() {
  const rayStore = useRayStore()
  const error = ref<string | null>(null)

  let cleanupListener: (() => void) | null = null

  async function startServer(port?: number): Promise<boolean> {
    try {
      error.value = null
      const result = await window.electronAPI.rayStart(port)

      if (result.success) {
        rayStore.setListening(true)
        setupEventListener()
        return true
      } else {
        error.value = result.error || 'Failed to start Ray server'
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start Ray server'
      return false
    }
  }

  async function stopServer(): Promise<boolean> {
    try {
      error.value = null
      const result = await window.electronAPI.rayStop()

      if (result.success) {
        rayStore.setListening(false)
        cleanupEventListener()
        return true
      } else {
        error.value = result.error || 'Failed to stop Ray server'
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to stop Ray server'
      return false
    }
  }

  async function toggleServer(): Promise<boolean> {
    if (rayStore.isListening) {
      const stopped = await stopServer()
      if (stopped) {
        rayStore.setPanelVisible(false)
      }
      return stopped
    } else {
      const started = await startServer()
      if (started) {
        rayStore.setPanelVisible(true)
      }
      return started
    }
  }

  function setupEventListener() {
    if (cleanupListener) return

    cleanupListener = window.electronAPI.onRayEvent((event) => {
      rayStore.addEvent(event)
    })
  }

  function cleanupEventListener() {
    if (cleanupListener) {
      cleanupListener()
      cleanupListener = null
    }
  }

  async function checkServerStatus(): Promise<boolean> {
    try {
      const status = await window.electronAPI.rayStatus()
      return status.isRunning
    } catch (e) {
      console.error('Failed to check Ray status:', e)
      return false
    }
  }

  onMounted(() => {
    // Always set up event listener - Ray server auto-starts in main process
    // isListening state is controlled by installation check, not server status
    setupEventListener()
  })

  onUnmounted(() => {
    cleanupEventListener()
  })

  return {
    error,
    startServer,
    stopServer,
    toggleServer,
    checkServerStatus
  }
}

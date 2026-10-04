import { ref, onMounted, onUnmounted } from 'vue'
import { useDebuggerStore } from '../stores/debuggerStore'

export function useDebugger() {
  const debuggerStore = useDebuggerStore()
  const error = ref<string | null>(null)

  let cleanupListener: (() => void) | null = null

  async function startServer(port?: number): Promise<boolean> {
    try {
      error.value = null
      const result = await window.electronAPI.debuggerStart(port)

      if (result.success) {
        debuggerStore.setListening(true)
        // The ports the servers bound, for the Dumps panel's hint
        const status = await window.electronAPI.debuggerStatus()
        debuggerStore.setPorts(status.ports ?? [])
        setupEventListener()
        return true
      } else {
        error.value = result.error || 'Failed to start Debugger server'
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start Debugger server'
      return false
    }
  }

  async function stopServer(): Promise<boolean> {
    try {
      error.value = null
      const result = await window.electronAPI.debuggerStop()

      if (result.success) {
        debuggerStore.setListening(false)
        cleanupEventListener()
        return true
      } else {
        error.value = result.error || 'Failed to stop Debugger server'
        return false
      }
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to stop Debugger server'
      return false
    }
  }

  async function toggleServer(): Promise<boolean> {
    if (debuggerStore.isListening) {
      const stopped = await stopServer()
      if (stopped) {
        debuggerStore.setPanelVisible(false)
      }
      return stopped
    } else {
      const started = await startServer()
      if (started) {
        debuggerStore.setPanelVisible(true)
      }
      return started
    }
  }

  function setupEventListener() {
    if (cleanupListener) return

    cleanupListener = window.electronAPI.onDebuggerEvent((event) => {
      debuggerStore.addEvent(event)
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
      const status = await window.electronAPI.debuggerStatus()
      debuggerStore.setPorts(status.ports ?? [])
      return status.isRunning
    } catch (e) {
      console.error('Failed to check Debugger status:', e)
      return false
    }
  }

  onMounted(() => {
    // Always set up event listener - Debugger server auto-starts in main process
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

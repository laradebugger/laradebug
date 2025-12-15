import { ref, onUnmounted } from 'vue'
import { useTabStore } from '../stores/tabStore'
import { usePailStore } from '../stores/pailStore'
import { useHttpStore } from '../stores/httpStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHistoryStore } from '../stores/historyStore'
import { useProjectStore } from '../stores/projectStore'

export function useTinker(getProjectPath: () => string) {
  const tabStore = useTabStore()
  const pailStore = usePailStore()
  const httpStore = useHttpStore()
  const debuggerStore = useDebuggerStore()
  const historyStore = useHistoryStore()
  const projectStore = useProjectStore()
  const isConnected = ref(false)
  const error = ref<string | null>(null)

  async function startSession(tabId: string): Promise<boolean> {
    const projectPath = getProjectPath()
    if (!projectPath) {
      error.value = 'No project path available'
      return false
    }

    try {
      error.value = null
      const sessionId = await window.electronAPI.startSession(projectPath)
      tabStore.setTabSession(tabId, sessionId)
      isConnected.value = true
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start session'
      return false
    }
  }

  async function execute(tabId: string): Promise<void> {
    const tab = tabStore.tabs.find((t) => t.id === tabId)
    if (!tab || !tab.code.trim()) {
      return
    }

    // Start session if not already running
    if (!tab.sessionId) {
      const started = await startSession(tabId)
      if (!started) return
    }

    const projectPath = getProjectPath()

    // Handle Pail (log tailing) if enabled - start fresh each time
    // Must await to ensure Pail is running before code execution
    if (pailStore.isEnabled && projectPath) {
      // Clear logs if clearOnRun is enabled
      if (pailStore.clearOnRun) {
        pailStore.clearLogs()
      }
      // PailService.start() internally calls stop() first if a process exists
      // We need to await this to ensure Pail is ready to capture logs
      try {
        const result = await window.electronAPI.pailStart(projectPath)
        if (result.success) {
          pailStore.setRunning(true)
        }
      } catch (e) {
        console.error('Failed to start Pail:', e)
      }
    }

    // Clear HTTP requests if clearOnRun is enabled
    if (httpStore.isEnabled && httpStore.clearOnRun) {
      httpStore.clearRequests()
    }

    // Clear debugger events if clearOnRun is enabled
    if (debuggerStore.isListening && debuggerStore.clearOnRun) {
      debuggerStore.clearEvents()
    }

    tabStore.setTabExecuting(tabId, true)

    try {
      const result = await window.electronAPI.executeCode(tab.sessionId!, tab.code, {
        interceptHttp: httpStore.isEnabled,
        interceptSql: tab.showSqlPanel
      })

      // Update SQL queries only if SQL listening is enabled
      if (tab.showSqlPanel) {
        tabStore.updateTabSqlQueries(tabId, result.sqlQueries || [])
      }

      // Update HTTP requests
      if (result.httpRequests && result.httpRequests.length > 0) {
        httpStore.addRequests(result.httpRequests)
      }

      if (result.success) {
        tabStore.updateTabOutput(tabId, result.output, result.outputFormat)

        // Save to history
        if (projectStore.activeProject) {
          historyStore.addEntry(projectStore.activeProject.id, {
            code: tab.code,
            output: result.output,
            outputFormat: result.outputFormat,
            executionTime: result.executionTime
          })
        }
      } else {
        const errorOutput = result.error
          ? `Error: ${result.error}\n${result.output}`
          : result.output
        tabStore.updateTabOutput(tabId, errorOutput, 'plain')
      }
    } catch (e) {
      tabStore.updateTabOutput(
        tabId,
        `Error: ${e instanceof Error ? e.message : 'Unknown error'}`,
        'plain'
      )
      tabStore.updateTabSqlQueries(tabId, [])
    } finally {
      // Stop pail after execution completes (don't block)
      if (pailStore.isEnabled && pailStore.isRunning && projectPath) {
        window.electronAPI.pailStop(projectPath).then(() => {
          pailStore.setRunning(false)
        })
      }
      tabStore.setTabExecuting(tabId, false)
    }
  }

  async function stopSession(tabId: string): Promise<void> {
    const tab = tabStore.tabs.find((t) => t.id === tabId)
    if (tab?.sessionId) {
      await window.electronAPI.stopSession(tab.sessionId)
      tabStore.setTabSession(tabId, null)
    }
  }

  function clearOutput(tabId: string): void {
    tabStore.updateTabOutput(tabId, '')
    tabStore.updateTabSqlQueries(tabId, [])
  }

  // Set up output listeners
  const cleanupOutputListener = window.electronAPI.onTinkerOutput((sessionId, output) => {
    // Find tab with this session
    const tab = tabStore.tabs.find((t) => t.sessionId === sessionId)
    if (tab) {
      // Real-time output streaming (optional - could just use final result)
    }
  })

  const cleanupErrorListener = window.electronAPI.onTinkerError((sessionId, errorMsg) => {
    const tab = tabStore.tabs.find((t) => t.sessionId === sessionId)
    if (tab) {
      tabStore.appendTabOutput(tab.id, `\nError: ${errorMsg}`)
    }
  })

  onUnmounted(() => {
    cleanupOutputListener()
    cleanupErrorListener()
  })

  return {
    isConnected,
    error,
    startSession,
    execute,
    stopSession,
    clearOutput
  }
}

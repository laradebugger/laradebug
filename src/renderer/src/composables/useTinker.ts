import { ref, onUnmounted, toRaw } from 'vue'
import { useSessionStore } from '../stores/sessionStore'
import { usePailStore } from '../stores/pailStore'
import { useHttpStore } from '../stores/httpStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHistoryStore } from '../stores/historyStore'
import { useProjectStore } from '../stores/projectStore'

export function useTinker() {
  const sessionStore = useSessionStore()
  const pailStore = usePailStore()
  const httpStore = useHttpStore()
  const debuggerStore = useDebuggerStore()
  const historyStore = useHistoryStore()
  const projectStore = useProjectStore()
  const isConnected = ref(false)
  const error = ref<string | null>(null)

  function getProjectPath(): string | undefined {
    return projectStore.activeProject?.path
  }

  async function startSession(projectId: string): Promise<boolean> {
    const projectPath = getProjectPath()
    if (!projectPath) {
      error.value = 'No project path available'
      return false
    }

    try {
      error.value = null
      const tinkerSessionId = await window.electronAPI.startSession(projectPath)
      sessionStore.setSessionId(projectId, tinkerSessionId)
      isConnected.value = true
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to start session'
      return false
    }
  }

  async function execute(projectId: string): Promise<void> {
    const session = sessionStore.getSession(projectId)
    if (!session || !session.code.trim()) {
      return
    }

    // Start session if not already running
    if (!session.sessionId) {
      const started = await startSession(projectId)
      if (!started) return
    }

    const projectPath = getProjectPath()

    // Resolve SSH settings early — needed for tunnel, pail, and execution
    const currentSession = sessionStore.getSession(projectId)!
    const project = projectStore.activeProject
    const sshConfig =
      currentSession.executionTarget !== 'local'
        ? project?.sshConfigs?.find((c) => c.id === currentSession.executionTarget)
        : undefined
    const sshSettings = sshConfig ? toRaw(sshConfig) : undefined

    // Set executing state immediately so the UI shows the running indicator
    sessionStore.setExecuting(projectId, true)

    // Open SSH reverse tunnel for debugger if remote + debugger listening
    let tunnelOpened = false
    if (sshSettings && debuggerStore.isListening) {
      try {
        const tunnelResult = await window.electronAPI.sshTunnelOpen(sshSettings, [23517, 9191])
        tunnelOpened = tunnelResult.success
        if (!tunnelResult.success) {
          console.warn('SSH tunnel failed (debugger events will not work):', tunnelResult.error)
        }
      } catch (e) {
        console.warn('Failed to open SSH tunnel:', e)
      }
    }

    // Handle Pail (log tailing) if enabled - start fresh each time
    if (pailStore.isEnabled && projectPath) {
      if (pailStore.clearOnRun) {
        pailStore.clearLogs()
      }
      try {
        const result = await window.electronAPI.pailStart(projectPath, sshSettings)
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

    // Start execution context for event filtering
    const executionId = sessionStore.startExecution(projectId)
    // Share the execution context with the debugger store for filtering
    debuggerStore.setCurrentExecutionContext(executionId, new Date().toISOString())

    try {
      // Re-fetch session to get the latest sessionId (may have changed)
      const latestSession = sessionStore.getSession(projectId)!

      const result = await window.electronAPI.executeCode(
        latestSession.sessionId!,
        latestSession.code,
        {
          interceptHttp: httpStore.isEnabled,
          interceptSql: latestSession.showSqlPanel,
          executionId,
          sshSettings,
          enableDebugger: tunnelOpened
        }
      )

      // Update SQL queries only if SQL listening is enabled
      if (currentSession.showSqlPanel) {
        sessionStore.updateSqlQueries(projectId, result.sqlQueries || [])
      }

      // Update HTTP requests
      if (result.httpRequests && result.httpRequests.length > 0) {
        httpStore.addRequests(result.httpRequests)
      }

      if (result.success) {
        sessionStore.updateOutput(projectId, result.output, result.outputFormat)

        // Save to history
        if (projectStore.activeProject) {
          historyStore.addEntry(projectStore.activeProject.id, {
            code: currentSession.code,
            output: result.output,
            outputFormat: result.outputFormat,
            executionTime: result.executionTime
          })
        }
      } else {
        const errorOutput = result.error
          ? `Error: ${result.error}\n${result.output}`
          : result.output
        sessionStore.updateOutput(projectId, errorOutput, 'plain')
      }
    } catch (e) {
      sessionStore.updateOutput(
        projectId,
        `Error: ${e instanceof Error ? e.message : 'Unknown error'}`,
        'plain'
      )
      sessionStore.updateSqlQueries(projectId, [])
    } finally {
      // Stop pail after execution completes
      // For SSH: delay to allow buffered log entries to arrive before killing
      if (pailStore.isEnabled && pailStore.isRunning && projectPath) {
        const stopPail = (): void => {
          window.electronAPI.pailStop(projectPath).then(() => {
            pailStore.setRunning(false)
          })
        }
        if (sshSettings) {
          setTimeout(stopPail, 1500)
        } else {
          stopPail()
        }
      }
      // Close SSH tunnel if we opened one (delay slightly so pail drain completes)
      if (sshSettings && tunnelOpened) {
        setTimeout(() => {
          window.electronAPI.sshTunnelClose(sshSettings).catch((e) => {
            console.warn('Failed to close SSH tunnel:', e)
          })
        }, 2000)
      }
      sessionStore.setExecuting(projectId, false)
      // End execution context
      sessionStore.endExecution(projectId)
      debuggerStore.endCurrentExecutionContext()
    }
  }

  async function cancel(projectId: string): Promise<void> {
    const session = sessionStore.getSession(projectId)
    if (session?.sessionId && session.isExecuting) {
      await window.electronAPI.cancelExecution(session.sessionId)
    }
  }

  async function stopSession(projectId: string): Promise<void> {
    const session = sessionStore.getSession(projectId)
    if (session?.sessionId) {
      await window.electronAPI.stopSession(session.sessionId)
      sessionStore.setSessionId(projectId, null)
    }
  }

  function clearOutput(projectId: string): void {
    sessionStore.updateOutput(projectId, '')
    sessionStore.updateSqlQueries(projectId, [])
  }

  // Set up output listeners
  const cleanupOutputListener = window.electronAPI.onTinkerOutput((tinkerSessionId, _output) => {
    // Find session with this Tinker session ID
    for (const [, session] of sessionStore.sessions) {
      if (session.sessionId === tinkerSessionId) {
        // Real-time output streaming (optional - could just use final result)
        break
      }
    }
  })

  const cleanupErrorListener = window.electronAPI.onTinkerError((tinkerSessionId, errorMsg) => {
    for (const [projectId, session] of sessionStore.sessions) {
      if (session.sessionId === tinkerSessionId) {
        sessionStore.appendOutput(projectId, `\nError: ${errorMsg}`)
        break
      }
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
    cancel,
    stopSession,
    clearOutput
  }
}

import { ref, toRaw } from 'vue'
import { useSessionStore, errorResult } from '../stores/sessionStore'
import { usePailStore } from '../stores/pailStore'
import { useHttpStore } from '../stores/httpStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHistoryStore } from '../stores/historyStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
import type { SshSettings, RunSource } from '@shared/types'
import { summaryOf } from '../utils/history'
import { debuggerTunnelPorts } from '../utils/debuggerPorts'

// The pail stop scheduled after a run, per project; a run that starts in the meantime cancels it
const pendingPailStops = new Map<string, ReturnType<typeof setTimeout>>()

export function useTinker() {
  const sessionStore = useSessionStore()
  const pailStore = usePailStore()
  const httpStore = useHttpStore()
  const debuggerStore = useDebuggerStore()
  const historyStore = useHistoryStore()
  const projectStore = useProjectStore()
  const settingsStore = useSettingsStore()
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

  /** The SSH settings a run for this project uses, or undefined for a local target. */
  function resolveSshSettings(projectId: string): SshSettings | undefined {
    const session = sessionStore.getSession(projectId)
    const project = projectStore.activeProject
    const sshConfig =
      session && session.executionTarget !== 'local'
        ? project?.sshConfigs?.find((c) => c.id === session.executionTarget)
        : undefined
    return sshConfig ? toRaw(sshConfig) : undefined
  }

  // override: run this code instead of the session's, marked with its source (a snippet's Run)
  async function execute(
    projectId: string,
    override?: { code: string; source: RunSource }
  ): Promise<void> {
    const session = sessionStore.getSession(projectId)
    const code = override?.code ?? session?.code ?? ''
    if (!session || !code.trim()) {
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
    const sshSettings = resolveSshSettings(projectId)

    // Set executing state immediately so the UI shows the running indicator
    sessionStore.setExecuting(projectId, true)

    // Open SSH reverse tunnel for debugger if remote + debugger listening
    let tunnelOpened = false
    if (sshSettings && debuggerStore.isListening) {
      try {
        const tunnelResult = await window.electronAPI.sshTunnelOpen(
          sshSettings,
          debuggerTunnelPorts(debuggerStore.ports, settingsStore.rayPort)
        )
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
      const pendingStop = pendingPailStops.get(projectPath)
      if (pendingStop !== undefined) {
        clearTimeout(pendingStop)
        pendingPailStops.delete(projectPath)
      }
      try {
        const result = await window.electronAPI.pailStart(projectPath, sshSettings)
        if (result.success) {
          pailStore.setRunning(true)
        } else {
          pailStore.setError(result.error || 'unknown error')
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
        override ? code : latestSession.code,
        {
          interceptHttp: httpStore.isEnabled,
          interceptSql: latestSession.captureSql,
          resultMode: settingsStore.resultMode,
          executionId,
          sshSettings,
          enableDebugger: tunnelOpened
        }
      )

      // Update SQL queries only if SQL listening is enabled
      if (currentSession.captureSql) {
        sessionStore.updateSqlQueries(projectId, result.sqlQueries || [])
      }

      // Update HTTP requests
      if (result.httpRequests && result.httpRequests.length > 0) {
        httpStore.addRequests(result.httpRequests)
      }

      if (override) result.source = override.source
      sessionStore.setResult(projectId, result)

      // Every finished run goes to history with what it came to; cancelled and timed-out ones do not
      if ((result.status === 'ok' || result.status === 'error') && projectStore.activeProject) {
        historyStore.addEntry(projectStore.activeProject.id, {
          runId: result.runId,
          source: result.source,
          code: override ? code : currentSession.code,
          output: result.output,
          outputFormat: 'plain',
          executionTime: result.executionTime,
          summary: summaryOf(result)
        })
      }
    } catch (e) {
      sessionStore.setResult(
        projectId,
        errorResult(e instanceof Error ? e.message : 'Unknown error')
      )
      sessionStore.updateSqlQueries(projectId, [])
    } finally {
      // Stop pail after execution completes
      // For SSH: delay to allow buffered log entries to arrive before killing
      if (pailStore.isEnabled && pailStore.isRunning && projectPath) {
        const stopPail = (): void => {
          pendingPailStops.delete(projectPath)
          window.electronAPI.pailStop(projectPath).then(() => {
            pailStore.setRunning(false)
          })
        }
        // A moment for tail to hand pail the last lines the run wrote
        pendingPailStops.set(projectPath, setTimeout(stopPail, sshSettings ? 1500 : 300))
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
    sessionStore.setResult(projectId, null)
    sessionStore.updateSqlQueries(projectId, [])
  }

  return {
    isConnected,
    error,
    startSession,
    execute,
    resolveSshSettings,
    cancel,
    stopSession,
    clearOutput
  }
}

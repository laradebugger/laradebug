import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { SQLQuery, ExecutionResult, ProjectInfo } from '@shared/types'

/** A result with no blocks, carrying only a message. Used when the run never produced one. */
export function errorResult(message: string): ExecutionResult {
  return {
    runId: `run_${crypto.randomUUID()}`,
    source: { kind: 'user' },
    status: 'error',
    resultMode: null,
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: message,
    exitCode: null,
    executionTime: 0,
    output: message
  }
}

// Re-export for backwards compatibility
export type { SQLQuery } from '@shared/types'

export interface ExecutionContext {
  executionId: string
  startTime: string // ISO timestamp
  endTime: string | null // ISO timestamp, null while executing
}

export type ExecutionTarget = 'local' | string

export interface Session {
  projectId: string
  code: string
  output: string // plain text of `result`, kept for the AI context and history
  sessionId: string | null // Tinker PHP session ID
  isExecuting: boolean
  startedAt: number | null // Date.now() when the current run began
  result: ExecutionResult | null // the last run; `output` mirrors its plain text
  runLog: ExecutionResult[] // the last 20 results, newest last; the assistant's "runs since your last message"
  sqlQueries: SQLQuery[]
  captureSql: boolean // whether runs capture their SQL (the runner's interceptSql)
  currentExecution: ExecutionContext | null // Current/last execution context
  executionTarget: ExecutionTarget // 'local' or SSH config id
  projectInfo: ProjectInfo | null // what the status bar shows; the last answer stays through a failed refresh
  projectInfoState: 'idle' | 'loading' | 'ready' | 'failed'
}

export const useSessionStore = defineStore('session', () => {
  // Map of projectId -> Session
  const sessions = ref<Map<string, Session>>(new Map())
  const activeProjectId = ref<string | null>(null)

  // Get or create session for a project
  function getOrCreateSession(projectId: string): Session {
    if (!sessions.value.has(projectId)) {
      sessions.value.set(projectId, {
        projectId,
        code: '',
        output: '',
        sessionId: null,
        isExecuting: false,
        startedAt: null,
        result: null,
        runLog: [],
        sqlQueries: [],
        captureSql: true,
        currentExecution: null,
        executionTarget: 'local',
        projectInfo: null,
        projectInfoState: 'idle'
      })
    }
    return sessions.value.get(projectId)!
  }

  // Get session for a project (returns undefined if not exists)
  function getSession(projectId: string): Session | undefined {
    return sessions.value.get(projectId)
  }

  // Active session computed
  const activeSession = computed(() => {
    if (!activeProjectId.value) return null
    return sessions.value.get(activeProjectId.value) || null
  })

  // Set the active project (creates session if needed)
  function setActiveProject(projectId: string): Session {
    activeProjectId.value = projectId
    return getOrCreateSession(projectId)
  }

  // Update code for a project
  function updateCode(projectId: string, code: string): void {
    const session = getOrCreateSession(projectId)
    session.code = code
  }

  // Set Tinker session ID
  function setSessionId(projectId: string, sessionId: string | null): void {
    const session = getOrCreateSession(projectId)
    session.sessionId = sessionId
  }

  // Set executing state
  function setExecuting(projectId: string, isExecuting: boolean): void {
    const session = getOrCreateSession(projectId)
    session.isExecuting = isExecuting
    session.startedAt = isExecuting ? Date.now() : null
    // A new run replaces the last result; showing a stale error while the fix runs misleads
    if (isExecuting) {
      session.result = null
      session.output = ''
    }
  }

  // Store the result of the last run; `output` mirrors its plain text for the AI and history
  const RUN_LOG_SIZE = 20
  function setResult(projectId: string, result: ExecutionResult | null): void {
    const session = getOrCreateSession(projectId)
    session.result = result
    session.output = result?.output ?? ''
    // The log feeds the assistant's "runs since your last message"; null (a clear) is not a run
    if (result) {
      session.runLog.push(result)
      if (session.runLog.length > RUN_LOG_SIZE) {
        session.runLog.splice(0, session.runLog.length - RUN_LOG_SIZE)
      }
    }
  }

  // Start a new execution context
  function startExecution(projectId: string): string {
    const session = getOrCreateSession(projectId)
    const executionId = crypto.randomUUID()
    session.currentExecution = {
      executionId,
      startTime: new Date().toISOString(),
      endTime: null
    }
    return executionId
  }

  // End the current execution context
  function endExecution(projectId: string): void {
    const session = getSession(projectId)
    if (session?.currentExecution) {
      session.currentExecution.endTime = new Date().toISOString()
    }
  }

  // Get current execution context
  function getCurrentExecution(projectId: string): ExecutionContext | null {
    return getSession(projectId)?.currentExecution ?? null
  }

  // Update SQL queries
  function updateSqlQueries(projectId: string, queries: SQLQuery[]): void {
    const session = getOrCreateSession(projectId)
    session.sqlQueries = queries
  }

  // Clear SQL queries
  function clearSqlQueries(projectId: string): void {
    const session = getSession(projectId)
    if (session) {
      session.sqlQueries = []
    }
  }

  // Switch SQL capture for the next runs
  function toggleCaptureSql(projectId: string): void {
    const session = getOrCreateSession(projectId)
    session.captureSql = !session.captureSql
  }

  // Set execution target (local or remote SSH)
  function setExecutionTarget(projectId: string, target: ExecutionTarget): void {
    const session = getOrCreateSession(projectId)
    session.executionTarget = target
  }

  function setProjectInfo(
    projectId: string,
    info: ProjectInfo | null,
    state: Session['projectInfoState']
  ): void {
    const session = getOrCreateSession(projectId)
    if (info) session.projectInfo = info // a failed refresh keeps the last values
    session.projectInfoState = state
  }

  function setCaptureSql(projectId: string, on: boolean): void {
    const session = getOrCreateSession(projectId)
    session.captureSql = on
  }

  // Clear session (stop Tinker, reset state)
  function clearSession(projectId: string): void {
    const session = getSession(projectId)
    if (session) {
      // Stop the Tinker session if running
      if (session.sessionId) {
        window.electronAPI.stopSession(session.sessionId).catch(console.error)
      }
      // Reset session state but keep the session in the map
      session.code = ''
      session.output = ''
      session.sessionId = null
      session.isExecuting = false
      session.startedAt = null
      session.result = null
      session.runLog = []
      session.sqlQueries = []
      session.captureSql = true
      session.currentExecution = null
      session.executionTarget = 'local'
    }
  }

  // Remove session entirely (used when project is removed)
  function removeSession(projectId: string): void {
    const session = getSession(projectId)
    if (session?.sessionId) {
      window.electronAPI.stopSession(session.sessionId).catch(console.error)
    }
    sessions.value.delete(projectId)
    if (activeProjectId.value === projectId) {
      activeProjectId.value = null
    }
  }

  return {
    sessions,
    activeProjectId,
    activeSession,
    getSession,
    getOrCreateSession,
    setActiveProject,
    updateCode,
    setSessionId,
    setExecuting,
    setResult,
    startExecution,
    endExecution,
    getCurrentExecution,
    updateSqlQueries,
    clearSqlQueries,
    toggleCaptureSql,
    setCaptureSql,
    setExecutionTarget,
    setProjectInfo,
    clearSession,
    removeSession
  }
})

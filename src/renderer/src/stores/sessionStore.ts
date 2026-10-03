import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { OutputFormat, SQLQuery, ExecutionResult } from '@shared/types'

/** A result with no blocks, carrying only a message. Used when the run never produced one. */
export function errorResult(message: string): ExecutionResult {
  return {
    status: 'error',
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
  output: string
  outputFormat: OutputFormat
  sessionId: string | null // Tinker PHP session ID
  isExecuting: boolean
  startedAt: number | null // Date.now() when the current run began
  result: ExecutionResult | null // the last run; `output` mirrors its plain text
  sqlQueries: SQLQuery[]
  showSqlPanel: boolean
  currentExecution: ExecutionContext | null // Current/last execution context
  executionTarget: ExecutionTarget // 'local' or SSH config id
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
        outputFormat: 'plain',
        sessionId: null,
        isExecuting: false,
        startedAt: null,
        result: null,
        sqlQueries: [],
        showSqlPanel: true, // Default to enabled
        currentExecution: null,
        executionTarget: 'local'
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

  // Update output for a project
  function updateOutput(projectId: string, output: string, outputFormat?: OutputFormat): void {
    const session = getOrCreateSession(projectId)
    session.output = output
    if (outputFormat) {
      session.outputFormat = outputFormat
    }
  }

  // Append to output
  function appendOutput(projectId: string, output: string): void {
    const session = getOrCreateSession(projectId)
    session.output += output
  }

  // Set output format
  function setOutputFormat(projectId: string, outputFormat: OutputFormat): void {
    const session = getOrCreateSession(projectId)
    session.outputFormat = outputFormat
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
  }

  // Store the result of the last run; `output` mirrors its plain text for the AI and history
  function setResult(projectId: string, result: ExecutionResult | null): void {
    const session = getOrCreateSession(projectId)
    session.result = result
    session.output = result?.output ?? ''
    session.outputFormat = 'plain'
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

  // Toggle SQL panel visibility
  function toggleSqlPanel(projectId: string): void {
    const session = getOrCreateSession(projectId)
    session.showSqlPanel = !session.showSqlPanel
  }

  // Set execution target (local or remote SSH)
  function setExecutionTarget(projectId: string, target: ExecutionTarget): void {
    const session = getOrCreateSession(projectId)
    session.executionTarget = target
  }

  // Set SQL panel visibility
  function setSqlPanelVisible(projectId: string, visible: boolean): void {
    const session = getOrCreateSession(projectId)
    session.showSqlPanel = visible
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
      session.outputFormat = 'plain'
      session.sessionId = null
      session.isExecuting = false
      session.startedAt = null
      session.result = null
      session.sqlQueries = []
      session.showSqlPanel = true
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
    updateOutput,
    appendOutput,
    setOutputFormat,
    setSessionId,
    setExecuting,
    setResult,
    startExecution,
    endExecution,
    getCurrentExecution,
    updateSqlQueries,
    clearSqlQueries,
    toggleSqlPanel,
    setSqlPanelVisible,
    setExecutionTarget,
    clearSession,
    removeSession
  }
})

import { ref, computed, toRaw } from 'vue'
import { useAIStore } from '../stores/aiStore'
import { useSessionStore, errorResult } from '../stores/sessionStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHttpStore } from '../stores/httpStore'
import { usePailStore } from '../stores/pailStore'
import { useFileStore } from '../stores/fileStore'
import { useProjectStore } from '../stores/projectStore'
import { notify } from '../stores/noticeStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useHistoryStore } from '../stores/historyStore'
import { useClaudeCodePermissionsModal } from './useClaudeCodePermissionsModal'
import type { AIContext, AIAttachment, ExecutionResult, ToolAnswer } from '@shared/types'

export function useAI() {
  const aiStore = useAIStore()
  const sessionStore = useSessionStore()
  const debuggerStore = useDebuggerStore()
  const httpStore = useHttpStore()
  const pailStore = usePailStore()
  const fileStore = useFileStore()
  const projectStore = useProjectStore()
  const settingsStore = useSettingsStore()
  const historyStore = useHistoryStore()
  const claudeCodePermissionsModal = useClaudeCodePermissionsModal()

  // The store keeps the IPC listeners for the app's lifetime; several components call useAI()
  aiStore.ensureListeners()

  const isTestingConnection = ref(false)
  const connectionError = ref<string | null>(null)
  // Shown when Terminal could not be opened for `claude auth login`
  const loginCommand = ref<string | null>(null)

  // Check if AI is enabled
  const isEnabled = computed(() => settingsStore.settings.ai?.enabled ?? false)

  // Check if AI is configured (has API key for selected provider)
  const isConfigured = computed(() => {
    const ai = settingsStore.settings.ai
    if (!ai?.enabled) return false

    switch (ai.provider) {
      case 'openai':
        return !!ai.openaiApiKey
      case 'anthropic':
        return !!ai.anthropicApiKey
      case 'google':
        return !!ai.googleApiKey
      case 'ollama':
      case 'claude-code':
        return true // No API key needed
      default:
        return false
    }
  })

  /**
   * Gather context from all stores to send to AI
   */
  function gatherContext(): AIContext {
    const activeProjectId = projectStore.activeProject?.id
    const session = activeProjectId ? sessionStore.getSession(activeProjectId) : null

    return {
      code: session?.code,
      output: session?.output,
      sqlQueries: session?.sqlQueries,
      httpRequests: httpStore.requests,
      debuggerEvents: debuggerStore.events,
      logs: pailStore.logs,
      openFiles: fileStore.openFiles.map((f) => ({
        path: f.path,
        name: f.name,
        language: f.language,
        content: f.content
      })),
      projectPath: projectStore.activeProject?.path
    }
  }

  /**
   * Send a message to the AI
   */
  async function sendMessage(content: string, attachments?: AIAttachment[]): Promise<void> {
    const provider = settingsStore.settings.ai.provider
    if (!isEnabled.value) {
      aiStore.setError({
        kind: 'unknown',
        message: 'AI is not enabled. Enable it in settings.',
        provider
      })
      return
    }

    if (!isConfigured.value) {
      aiStore.setError({
        kind: 'auth',
        message: 'Add your API key in settings to use AI.',
        provider
      })
      return
    }

    // macOS-only: pre-flight TCC prompts once on the first Claude Code send,
    // so the user sees an in-app checklist that explains which protected
    // folders Claude Code may need and why, before macOS shows its own
    // permission dialogs.
    const ai = settingsStore.settings.ai
    if (
      window.electronAPI.platform === 'darwin' &&
      ai?.provider === 'claude-code' &&
      !ai.claudeCodePermissions?.modalShown
    ) {
      await claudeCodePermissionsModal.open()
    }

    // Ensure we have a conversation
    if (!aiStore.conversationId) {
      aiStore.newConversation()
    }

    aiStore.addUserMessage(content, attachments)
    loginCommand.value = null
    await dispatch()
  }

  /** Send the conversation as it stands to the main process. */
  async function dispatch(): Promise<void> {
    const context = gatherContext()
    try {
      // Reactive objects cannot cross IPC
      const plainMessages = JSON.parse(JSON.stringify(toRaw(aiStore.messages)))
      const plainContext = JSON.parse(JSON.stringify(context))
      await window.electronAPI.aiSendMessage(aiStore.conversationId!, plainMessages, plainContext)
    } catch (error) {
      aiStore.setError({
        kind: 'unknown',
        message: error instanceof Error ? error.message : 'Failed to send message',
        provider: settingsStore.settings.ai.provider
      })
    }
  }

  /** Re-send the last user message after a failure. */
  async function retry(): Promise<void> {
    if (!aiStore.lastUserMessage || !aiStore.conversationId) return
    aiStore.dropFailedTurn()
    loginCommand.value = null
    await dispatch()
  }

  async function openClaudeLogin(): Promise<void> {
    const result = await window.electronAPI.aiOpenClaudeLogin()
    loginCommand.value = result.opened ? null : result.command
  }

  /**
   * Cancel the current stream
   */
  function cancelStream(): void {
    if (aiStore.conversationId) {
      window.electronAPI.aiCancelStream(aiStore.conversationId)
      aiStore.cancelStreaming()
    }
  }

  /**
   * Apply suggested code to the editor
   */
  function applyToEditor(code: string): void {
    const activeProjectId = projectStore.activeProject?.id
    if (activeProjectId) {
      sessionStore.updateCode(activeProjectId, code)
    }
  }

  /**
   * Apply suggested code to a file in the project
   */
  async function applyToFile(
    relativePath: string,
    content: string
  ): Promise<{ success: boolean; error?: string }> {
    const projectPath = projectStore.activeProject?.path
    if (!projectPath) {
      return { success: false, error: 'No active project' }
    }

    // Construct full path
    const fullPath = `${projectPath}/${relativePath}`

    let result: { success: boolean; error?: string }
    try {
      result = await window.electronAPI.writeFile(fullPath, content)
    } catch (error) {
      result = {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to write file'
      }
    }
    if (result.success) {
      notify({ kind: 'success', scope: 'assistant', message: `Written to ${relativePath}` })
    } else {
      notify({
        kind: 'error',
        scope: 'assistant',
        message: `Could not write ${relativePath}: ${result.error ?? 'unknown error'}`,
        action: {
          label: 'Retry',
          run: async () => {
            await applyToFile(relativePath, content)
          }
        }
      })
    }
    return result
  }

  /**
   * Test the AI connection with current settings
   */
  async function testConnection(): Promise<{ success: boolean; error?: string }> {
    isTestingConnection.value = true
    connectionError.value = null

    try {
      const result = await window.electronAPI.aiTestConnection()
      if (!result.success) {
        connectionError.value = result.error || 'Connection failed'
      }
      return result
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Connection failed'
      connectionError.value = errorMsg
      return { success: false, error: errorMsg }
    } finally {
      isTestingConnection.value = false
    }
  }

  /**
   * Drop any main-process state (active stream, Claude Code session) tied to
   * the current conversation so the next turn starts from a clean slate.
   */
  function clearBackendConversation(): void {
    const oldId = aiStore.conversationId
    if (!oldId) return
    window.electronAPI.aiClearConversation(oldId).catch((err) => {
      console.warn('Failed to clear AI conversation on main process:', err)
    })
  }

  /**
   * Start a new conversation
   */
  function newConversation(): void {
    clearBackendConversation()
    aiStore.newConversation()
  }

  /**
   * Clear all messages
   */
  function clearMessages(): void {
    clearBackendConversation()
    aiStore.clearMessages()
  }

  /**
   * Approve a run request: execute through the session so every panel
   * updates, then hand the whole result to the model.
   */
  async function approveRun(requestId: string): Promise<void> {
    const request = aiStore.toolRequests.find((r) => r.id === requestId)
    if (!request) return
    aiStore.removeToolRequest(requestId)
    const code = typeof request.input.code === 'string' ? request.input.code : ''

    // The project the model was reading, even if the user has switched since
    const project = request.projectPath
      ? projectStore.projects.find((p) => p.path === request.projectPath)
      : projectStore.activeProject
    if (!project) return finishRun(requestId, errorResult('No project is open for this run'))
    const projectId = project.id
    const projectPath = project.path

    let session = sessionStore.getOrCreateSession(projectId)
    if (!session.sessionId) {
      try {
        sessionStore.setSessionId(projectId, await window.electronAPI.startSession(projectPath))
        session = sessionStore.getSession(projectId)!
      } catch (error) {
        return finishRun(
          requestId,
          errorResult(
            `Failed to start Tinker session: ${error instanceof Error ? error.message : 'Unknown error'}`
          )
        )
      }
    }

    sessionStore.setExecuting(projectId, true)
    try {
      const result = await window.electronAPI.executeCode(session.sessionId!, code, {
        interceptHttp: httpStore.isEnabled,
        interceptSql: session.captureSql,
        resultMode: settingsStore.resultMode
      })
      if (session.captureSql && result.sqlQueries) {
        sessionStore.updateSqlQueries(projectId, result.sqlQueries)
      }
      if (result.httpRequests?.length) httpStore.addRequests(result.httpRequests)
      // The ledger shows it as the assistant's run, with the code it ran one click away
      result.source = { kind: 'assistant', code, model: settingsStore.settings.ai.model }
      sessionStore.setResult(projectId, result)
      if (result.status === 'ok') {
        historyStore.addEntry(projectId, {
          runId: result.runId,
          source: result.source,
          code,
          output: result.output,
          outputFormat: 'plain',
          executionTime: result.executionTime
        })
      }
      await finishRun(requestId, result)
    } catch (error) {
      const result = errorResult(error instanceof Error ? error.message : 'Execution failed')
      sessionStore.setResult(projectId, result)
      await finishRun(requestId, result)
    } finally {
      sessionStore.setExecuting(projectId, false)
    }
  }

  function finishRun(requestId: string, result: ExecutionResult): Promise<void> {
    return window.electronAPI.aiResolveToolResult(requestId, JSON.parse(JSON.stringify(result)))
  }

  function answerPermission(requestId: string, answer: ToolAnswer): void {
    aiStore.removeToolRequest(requestId)
    window.electronAPI.aiAnswerToolRequest(requestId, answer)
  }

  function denyRequest(requestId: string): void {
    answerPermission(requestId, { behavior: 'deny' })
  }

  return {
    // State from store
    messages: computed(() => aiStore.messages),
    isWaiting: computed(() => aiStore.isWaiting),
    isStreaming: computed(() => aiStore.isStreaming),
    streamingContent: computed(() => aiStore.streamingContent),
    showPanel: computed(() => aiStore.showPanel),
    error: computed(() => aiStore.error),
    hasMessages: computed(() => aiStore.hasMessages),
    toolRequests: computed(() => aiStore.toolRequests),

    // Local state
    isTestingConnection,
    connectionError,
    loginCommand,
    isEnabled,
    isConfigured,

    // Actions
    sendMessage,
    cancelStream,
    applyToEditor,
    applyToFile,
    testConnection,
    newConversation,
    clearMessages,
    approveRun,
    answerPermission,
    denyRequest,
    retry,
    openClaudeLogin,

    // Panel controls
    togglePanel: () => aiStore.togglePanel(),
    openPanel: () => aiStore.openPanel(),
    closePanel: () => aiStore.closePanel()
  }
}

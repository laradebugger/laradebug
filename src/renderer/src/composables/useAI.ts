import { ref, onMounted, onUnmounted, computed, toRaw } from 'vue'
import { useAIStore } from '../stores/aiStore'
import { useSessionStore } from '../stores/sessionStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHttpStore } from '../stores/httpStore'
import { usePailStore } from '../stores/pailStore'
import { useFileStore } from '../stores/fileStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useClaudeCodePermissionsModal } from './useClaudeCodePermissionsModal'
import type { AIContext, AIAttachment } from '@shared/types'

export function useAI() {
  const aiStore = useAIStore()
  const sessionStore = useSessionStore()
  const debuggerStore = useDebuggerStore()
  const httpStore = useHttpStore()
  const pailStore = usePailStore()
  const fileStore = useFileStore()
  const projectStore = useProjectStore()
  const settingsStore = useSettingsStore()
  const claudeCodePermissionsModal = useClaudeCodePermissionsModal()

  const isTestingConnection = ref(false)
  const connectionError = ref<string | null>(null)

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
    if (!isEnabled.value) {
      aiStore.setError('AI is not enabled. Please enable it in settings.')
      return
    }

    if (!isConfigured.value) {
      aiStore.setError('AI is not configured. Please add your API key in settings.')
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

    // Add user message
    aiStore.addUserMessage(content, attachments)

    // Gather context
    const context = gatherContext()

    try {
      // Send to main process - convert reactive objects to plain objects for IPC
      const plainMessages = JSON.parse(JSON.stringify(toRaw(aiStore.messages)))
      const plainContext = JSON.parse(JSON.stringify(context))

      await window.electronAPI.aiSendMessage(aiStore.conversationId!, plainMessages, plainContext)
    } catch (error) {
      aiStore.setError(error instanceof Error ? error.message : 'Failed to send message')
    }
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

    try {
      const result = await window.electronAPI.writeFile(fullPath, content)
      return result
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to write file'
      }
    }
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
   * Approve a pending tool call - executes through the active session
   * so that output populates all panels (SQL, HTTP, output, etc.)
   */
  async function approveTool(toolCallId: string): Promise<void> {
    const projectId = projectStore.activeProject?.id
    if (!projectId) {
      console.error('No active project')
      return
    }

    // Find the pending tool call to get the code
    const toolCall = aiStore.pendingToolCalls.find((tc) => tc.id === toolCallId)
    if (!toolCall) {
      console.error('Tool call not found:', toolCallId)
      return
    }

    const code = toolCall.args.code as string
    if (!code) {
      console.error('No code in tool call')
      return
    }

    // Get or create the session state
    let session = sessionStore.getOrCreateSession(projectId)

    // Start a Tinker session if one doesn't exist
    if (!session.sessionId) {
      const projectPath = projectStore.activeProject?.path
      if (!projectPath) {
        window.electronAPI.aiResolveToolResult(toolCallId, {
          output: '',
          error: 'No project path available'
        })
        aiStore.removePendingToolCall(toolCallId)
        return
      }

      try {
        const newSessionId = await window.electronAPI.startSession(projectPath)
        sessionStore.setSessionId(projectId, newSessionId)
        session = sessionStore.getSession(projectId)!
      } catch (error) {
        window.electronAPI.aiResolveToolResult(toolCallId, {
          output: '',
          error: `Failed to start Tinker session: ${error instanceof Error ? error.message : 'Unknown error'}`
        })
        aiStore.removePendingToolCall(toolCallId)
        return
      }
    }

    // Remove the pending tool call from UI
    aiStore.removePendingToolCall(toolCallId)

    // Mark session as executing
    sessionStore.setExecuting(projectId, true)

    try {
      // Execute through the existing session (same flow as normal execution)
      const result = await window.electronAPI.executeCode(session.sessionId!, code, {
        interceptHttp: httpStore.isEnabled,
        interceptSql: session.showSqlPanel
      })

      // Update SQL queries if enabled
      if (session.showSqlPanel && result.sqlQueries) {
        sessionStore.updateSqlQueries(projectId, result.sqlQueries)
      }

      // Update HTTP requests if any
      if (result.httpRequests && result.httpRequests.length > 0) {
        httpStore.addRequests(result.httpRequests)
      }

      // Update output panel
      if (result.success) {
        sessionStore.updateOutput(projectId, result.output, result.outputFormat)
      } else {
        const errorOutput = result.error
          ? `Error: ${result.error}\n${result.output}`
          : result.output
        sessionStore.updateOutput(projectId, errorOutput, 'plain')
      }

      // Send result back to AI
      window.electronAPI.aiResolveToolResult(toolCallId, {
        output: result.output || '',
        error: result.error
      })
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : 'Execution failed'
      sessionStore.updateOutput(projectId, `Error: ${errorMsg}`, 'plain')

      // Send error back to AI
      window.electronAPI.aiResolveToolResult(toolCallId, {
        output: '',
        error: errorMsg
      })
    } finally {
      sessionStore.setExecuting(projectId, false)
    }
  }

  /**
   * Reject a pending tool call
   */
  function rejectTool(toolCallId: string): void {
    window.electronAPI.aiRejectTool(toolCallId)
    aiStore.removePendingToolCall(toolCallId)
  }

  onMounted(() => {
    // Setup IPC listeners in the store
    aiStore.setupListeners()
  })

  onUnmounted(() => {
    // Cleanup listeners
    aiStore.cleanupListeners()
  })

  return {
    // State from store
    messages: computed(() => aiStore.messages),
    isWaiting: computed(() => aiStore.isWaiting),
    isStreaming: computed(() => aiStore.isStreaming),
    streamingContent: computed(() => aiStore.streamingContent),
    showPanel: computed(() => aiStore.showPanel),
    error: computed(() => aiStore.error),
    hasMessages: computed(() => aiStore.hasMessages),
    pendingToolCalls: computed(() => aiStore.pendingToolCalls),

    // Local state
    isTestingConnection,
    connectionError,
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
    approveTool,
    rejectTool,

    // Panel controls
    togglePanel: () => aiStore.togglePanel(),
    openPanel: () => aiStore.openPanel(),
    closePanel: () => aiStore.closePanel()
  }
}

import { ref, onMounted, onUnmounted, computed, toRaw } from 'vue'
import { useAIStore } from '../stores/aiStore'
import { useSessionStore } from '../stores/sessionStore'
import { useDebuggerStore } from '../stores/debuggerStore'
import { useHttpStore } from '../stores/httpStore'
import { usePailStore } from '../stores/pailStore'
import { useFileStore } from '../stores/fileStore'
import { useProjectStore } from '../stores/projectStore'
import { useSettingsStore } from '../stores/settingsStore'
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
        return true // Ollama doesn't need API key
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
  async function sendMessage(
    content: string,
    attachments?: AIAttachment[]
  ): Promise<void> {
    if (!isEnabled.value) {
      aiStore.setError('AI is not enabled. Please enable it in settings.')
      return
    }

    if (!isConfigured.value) {
      aiStore.setError('AI is not configured. Please add your API key in settings.')
      return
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

      await window.electronAPI.aiSendMessage(
        aiStore.conversationId!,
        plainMessages,
        plainContext
      )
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
  async function applyToFile(relativePath: string, content: string): Promise<{ success: boolean; error?: string }> {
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
      return { success: false, error: error instanceof Error ? error.message : 'Failed to write file' }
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
   * Start a new conversation
   */
  function newConversation(): void {
    aiStore.newConversation()
  }

  /**
   * Clear all messages
   */
  function clearMessages(): void {
    aiStore.clearMessages()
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

    // Panel controls
    togglePanel: () => aiStore.togglePanel(),
    openPanel: () => aiStore.openPanel(),
    closePanel: () => aiStore.closePanel()
  }
}

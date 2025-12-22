import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { AIMessage, AIStreamChunk } from '@shared/types'

export interface PendingToolCall {
  id: string
  toolName: string
  args: Record<string, unknown>
  description: string
}

export interface ToolActivity {
  toolName: string
  args?: Record<string, unknown>
  result?: string
  status: 'calling' | 'completed'
}

export const useAIStore = defineStore('ai', () => {
  // State
  const messages = ref<AIMessage[]>([])
  const isWaiting = ref(false) // Waiting for first response chunk
  const isStreaming = ref(false)
  const streamingContent = ref('')
  const streamingMessageId = ref<string | null>(null)
  const streamingToolActivity = ref<ToolActivity[]>([]) // Track tool calls during streaming
  const conversationId = ref<string | null>(null)
  const showPanel = ref(false)
  const error = ref<string | null>(null)
  const pendingToolCalls = ref<PendingToolCall[]>([])
  // Store tool activity per message ID (using object for Vue reactivity)
  const messageToolActivity = ref<Record<string, ToolActivity[]>>({})

  // Computed
  const hasMessages = computed(() => messages.value.length > 0)
  const lastMessage = computed(() =>
    messages.value.length > 0 ? messages.value[messages.value.length - 1] : null
  )

  // Generate a new conversation ID
  function newConversation(): string {
    conversationId.value = `conv_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    messages.value = []
    streamingContent.value = ''
    streamingMessageId.value = null
    error.value = null
    return conversationId.value
  }

  // Add a user message and start waiting for response
  function addUserMessage(content: string, attachments?: AIMessage['attachments']): AIMessage {
    const message: AIMessage = {
      id: `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
      attachments
    }
    messages.value.push(message)
    isWaiting.value = true // Start waiting immediately
    streamingToolActivity.value = [] // Reset tool activity for new request
    error.value = null
    return message
  }

  // Start streaming an assistant response
  function startStreaming(messageId: string): void {
    isWaiting.value = false // Stop waiting, start streaming
    isStreaming.value = true
    streamingMessageId.value = messageId
    streamingContent.value = ''
    // Don't reset streamingToolActivity here - tools execute BEFORE text starts streaming
    error.value = null
  }

  // Append content to the streaming message
  function appendStreamContent(delta: string): void {
    streamingContent.value += delta
  }

  // Add tool activity during streaming
  function addToolActivity(activity: {
    type: 'call' | 'result'
    toolName: string
    args?: Record<string, unknown>
    result?: string
  }): void {
    if (activity.type === 'call') {
      streamingToolActivity.value.push({
        toolName: activity.toolName,
        args: activity.args,
        status: 'calling'
      })
    } else if (activity.type === 'result') {
      // Update the existing activity to completed
      const existing = streamingToolActivity.value.find(
        (a) => a.toolName === activity.toolName && a.status === 'calling'
      )
      if (existing) {
        existing.status = 'completed'
        existing.result = activity.result
      }
    }
  }

  // Get tool activity for a specific message
  function getToolActivityForMessage(messageId: string): ToolActivity[] {
    return messageToolActivity.value[messageId] || []
  }

  // Finish streaming and add the message
  function finishStreaming(): AIMessage | null {
    if (!streamingMessageId.value) return null

    const message: AIMessage = {
      id: streamingMessageId.value,
      role: 'assistant',
      content: streamingContent.value,
      timestamp: new Date().toISOString()
    }
    messages.value.push(message)

    // Store the tool activity for this message
    if (streamingToolActivity.value.length > 0) {
      messageToolActivity.value[streamingMessageId.value] = [...streamingToolActivity.value]
    }

    isStreaming.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingToolActivity.value = []

    return message
  }

  // Cancel streaming
  function cancelStreaming(): void {
    isStreaming.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingToolActivity.value = []
  }

  // Set error
  function setError(errorMessage: string): void {
    error.value = errorMessage
    isWaiting.value = false
    isStreaming.value = false
  }

  // Clear error
  function clearError(): void {
    error.value = null
  }

  // Clear all messages
  function clearMessages(): void {
    messages.value = []
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingToolActivity.value = []
    messageToolActivity.value = {}
    error.value = null
    pendingToolCalls.value = []
  }

  // Add a pending tool call
  function addPendingToolCall(toolCall: PendingToolCall): void {
    pendingToolCalls.value.push(toolCall)
  }

  // Remove a pending tool call
  function removePendingToolCall(toolCallId: string): void {
    pendingToolCalls.value = pendingToolCalls.value.filter((tc) => tc.id !== toolCallId)
  }

  // Toggle panel visibility
  function togglePanel(): void {
    showPanel.value = !showPanel.value
  }

  function openPanel(): void {
    showPanel.value = true
  }

  function closePanel(): void {
    showPanel.value = false
  }

  // Setup IPC listeners
  let cleanupChunk: (() => void) | null = null
  let cleanupError: (() => void) | null = null
  let cleanupToolApproval: (() => void) | null = null
  let cleanupToolActivity: (() => void) | null = null

  function setupListeners(): void {
    // Clean up any existing listeners first to prevent duplicates
    cleanupListeners()

    // Stream chunk handler
    cleanupChunk = window.electronAPI.onAIStreamChunk((chunk: AIStreamChunk) => {
      if (chunk.conversationId !== conversationId.value) return

      if (!isStreaming.value) {
        startStreaming(chunk.messageId)
      }

      if (chunk.done) {
        finishStreaming()
      } else {
        appendStreamContent(chunk.delta)
      }
    })

    // Error handler
    cleanupError = window.electronAPI.onAIStreamError((err) => {
      if (err.conversationId === conversationId.value) {
        setError(err.error)
      }
    })

    // Tool approval handler
    cleanupToolApproval = window.electronAPI.onAIToolApprovalRequired((toolCall) => {
      addPendingToolCall(toolCall)
    })

    // Tool activity handler
    cleanupToolActivity = window.electronAPI.onAIToolActivity((activity) => {
      if (activity.conversationId === conversationId.value) {
        addToolActivity(activity)
      }
    })
  }

  function cleanupListeners(): void {
    cleanupChunk?.()
    cleanupError?.()
    cleanupToolApproval?.()
    cleanupToolActivity?.()
  }

  return {
    // State
    messages,
    isWaiting,
    isStreaming,
    streamingContent,
    streamingMessageId,
    streamingToolActivity,
    conversationId,
    showPanel,
    error,
    pendingToolCalls,

    // Computed
    hasMessages,
    lastMessage,

    // Actions
    newConversation,
    addUserMessage,
    startStreaming,
    appendStreamContent,
    addToolActivity,
    getToolActivityForMessage,
    finishStreaming,
    cancelStreaming,
    setError,
    clearError,
    clearMessages,
    addPendingToolCall,
    removePendingToolCall,
    togglePanel,
    openPanel,
    closePanel,
    setupListeners,
    cleanupListeners
  }
})

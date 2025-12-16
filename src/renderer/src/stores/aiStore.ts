import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { AIMessage, AIStreamChunk } from '@shared/types'

export const useAIStore = defineStore('ai', () => {
  // State
  const messages = ref<AIMessage[]>([])
  const isWaiting = ref(false) // Waiting for first response chunk
  const isStreaming = ref(false)
  const streamingContent = ref('')
  const streamingMessageId = ref<string | null>(null)
  const conversationId = ref<string | null>(null)
  const showPanel = ref(false)
  const error = ref<string | null>(null)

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
    error.value = null
    return message
  }

  // Start streaming an assistant response
  function startStreaming(messageId: string): void {
    isWaiting.value = false // Stop waiting, start streaming
    isStreaming.value = true
    streamingMessageId.value = messageId
    streamingContent.value = ''
    error.value = null
  }

  // Append content to the streaming message
  function appendStreamContent(delta: string): void {
    streamingContent.value += delta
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

    isStreaming.value = false
    streamingContent.value = ''
    streamingMessageId.value = null

    return message
  }

  // Cancel streaming
  function cancelStreaming(): void {
    isStreaming.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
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
    error.value = null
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

  function setupListeners(): void {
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
  }

  function cleanupListeners(): void {
    cleanupChunk?.()
    cleanupError?.()
  }

  return {
    // State
    messages,
    isWaiting,
    isStreaming,
    streamingContent,
    streamingMessageId,
    conversationId,
    showPanel,
    error,

    // Computed
    hasMessages,
    lastMessage,

    // Actions
    newConversation,
    addUserMessage,
    startStreaming,
    appendStreamContent,
    finishStreaming,
    cancelStreaming,
    setError,
    clearError,
    clearMessages,
    togglePanel,
    openPanel,
    closePanel,
    setupListeners,
    cleanupListeners
  }
})

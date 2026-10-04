import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  AIAttachment,
  AIErrorInfo,
  AIMessage,
  AIStreamChunk,
  AttachmentChip,
  ToolActivityEvent,
  ToolRequest
} from '@shared/types'
import { toChip, type RunsChoice, type Seen } from '../assistant/context'

export interface ToolActivityRow {
  toolCallId: string
  toolName: string
  input?: Record<string, unknown>
  summary?: string
  status: 'calling' | 'completed' | 'error'
}

function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

export const useAIStore = defineStore('ai', () => {
  const messages = ref<AIMessage[]>([])
  const isWaiting = ref(false) // sent, nothing back yet
  const isStreaming = ref(false)
  const streamingContent = ref('')
  const streamingMessageId = ref<string | null>(null)
  const streamingActivity = ref<ToolActivityRow[]>([]) // tool rows of the turn in progress
  const messageToolActivity = ref<Record<string, ToolActivityRow[]>>({})
  const conversationId = ref<string | null>(null)
  const showPanel = ref(false)
  const error = ref<AIErrorInfo | null>(null)
  const toolRequests = ref<ToolRequest[]>([]) // cards waiting for the user

  // What the composer will send besides the delta, and what the model has already seen
  const seen = ref<Seen>({ codeHash: null, runIds: [] })
  const focused = ref<AttachmentChip[]>([]) // from Ask or +, sent once
  const sticky = ref<AttachmentChip[]>([]) // file, request, log, dump: until ×
  const dismissed = ref<string[]>([]) // automatic chip ids × for this message
  const runsChoice = ref<RunsChoice>('latest')
  const queued = ref<string | null>(null) // one follow-up typed while a turn runs
  // The store cannot call useAI, so the composable hands it one sender for the queue
  let queueSender: ((text: string) => void) | null = null

  const hasMessages = computed(() => messages.value.length > 0)
  const lastMessage = computed(() => messages.value[messages.value.length - 1] ?? null)
  const lastUserMessage = computed(
    () => [...messages.value].reverse().find((m) => m.role === 'user') ?? null
  )

  function newConversation(): string {
    conversationId.value = newId('conv')
    messages.value = []
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    messageToolActivity.value = {}
    toolRequests.value = []
    error.value = null
    isWaiting.value = false
    isStreaming.value = false
    seen.value = { codeHash: null, runIds: [] }
    focused.value = []
    sticky.value = []
    dismissed.value = []
    runsChoice.value = 'latest'
    queued.value = null
    return conversationId.value
  }

  /** An id for the thread without touching what the user already attached */
  function ensureConversation(): string {
    if (!conversationId.value) conversationId.value = newId('conv')
    return conversationId.value
  }

  function addUserMessage(
    content: string,
    attachments?: AIMessage['attachments'],
    prompt?: string
  ): AIMessage {
    const message: AIMessage = {
      id: newId('msg'),
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
      attachments,
      ...(prompt ? { prompt } : {})
    }
    messages.value.push(message)
    isWaiting.value = true
    streamingActivity.value = []
    error.value = null
    return message
  }

  function startStreaming(messageId: string): void {
    isWaiting.value = false
    isStreaming.value = true
    streamingMessageId.value = messageId
    streamingContent.value = ''
    error.value = null
  }

  function appendStreamContent(delta: string): void {
    streamingContent.value += delta
  }

  // One row per tool call; later phases update the row
  function applyActivity(event: ToolActivityEvent): void {
    const row = streamingActivity.value.find((r) => r.toolCallId === event.toolCallId)
    if (event.phase === 'call') {
      if (row) return
      streamingActivity.value.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
        summary: undefined,
        status: 'calling'
      })
      return
    }
    const status = event.phase === 'error' ? 'error' : 'completed'
    if (row) {
      row.status = status
      row.summary = event.summary
    } else {
      streamingActivity.value.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
        summary: event.summary,
        status
      })
    }
  }

  function getToolActivityForMessage(messageId: string): ToolActivityRow[] {
    return messageToolActivity.value[messageId] || []
  }

  function finishStreaming(): AIMessage | null {
    const id = streamingMessageId.value
    if (!id) {
      // a turn of tool calls only still ends the waiting state
      isWaiting.value = false
      return null
    }
    const message: AIMessage = {
      id,
      role: 'assistant',
      content: streamingContent.value,
      timestamp: new Date().toISOString()
    }
    messages.value.push(message)
    if (streamingActivity.value.length > 0) {
      messageToolActivity.value[id] = [...streamingActivity.value]
    }
    isStreaming.value = false
    isWaiting.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    flushQueue()
    return message
  }

  // A follow-up typed during the turn goes out now that the turn ended cleanly
  function flushQueue(): void {
    if (queued.value && !error.value && queueSender) {
      const text = queued.value
      queued.value = null
      queueSender(text)
    }
  }

  function attachFocus(a: AIAttachment): void {
    const chip = toChip(a)
    if (chip.sticky) return addSticky(a)
    if (!focused.value.some((c) => c.id === chip.id)) focused.value.push(chip)
  }
  function addSticky(a: AIAttachment): void {
    const chip = toChip(a)
    if (!sticky.value.some((c) => c.id === chip.id)) sticky.value.push(chip)
  }
  function removeChip(id: string): void {
    focused.value = focused.value.filter((c) => c.id !== id)
    sticky.value = sticky.value.filter((c) => c.id !== id)
  }
  function dismissAutomatic(id: string): void {
    if (!dismissed.value.includes(id)) dismissed.value.push(id)
  }
  function setRunsChoice(choice: RunsChoice): void {
    runsChoice.value = choice
  }
  function markSeen(codeHash: string | null, runIds: string[]): void {
    seen.value = {
      codeHash: codeHash ?? seen.value.codeHash,
      runIds: [...new Set([...seen.value.runIds, ...runIds])]
    }
  }
  // After a message went out: focused and dismissed were for that message; sticky stays
  function afterTurn(): void {
    focused.value = []
    dismissed.value = []
    runsChoice.value = 'latest'
  }
  function setQueued(text: string | null): void {
    queued.value = text
  }
  function setQueueSender(fn: (text: string) => void): void {
    queueSender = fn
  }

  function cancelStreaming(): void {
    isStreaming.value = false
    isWaiting.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    toolRequests.value = []
  }

  function setError(info: AIErrorInfo): void {
    error.value = info
    isWaiting.value = false
    isStreaming.value = false
    toolRequests.value = []
  }

  function clearError(): void {
    error.value = null
  }

  // Before a retry: forget the failed assistant turn, keep the user's message
  function dropFailedTurn(): void {
    error.value = null
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    toolRequests.value = []
    isStreaming.value = false
    isWaiting.value = true
  }

  function clearMessages(): void {
    newConversation()
  }

  function addToolRequest(request: ToolRequest): void {
    if (request.conversationId !== conversationId.value) return
    // A request that arrives after Stop or an error has nobody waiting for its answer
    if (!isWaiting.value && !isStreaming.value) return
    toolRequests.value.push(request)
  }

  function removeToolRequest(id: string): void {
    toolRequests.value = toolRequests.value.filter((r) => r.id !== id)
  }

  function togglePanel(): void {
    showPanel.value = !showPanel.value
  }

  function openPanel(): void {
    showPanel.value = true
  }

  function closePanel(): void {
    showPanel.value = false
  }

  // The store outlives every component, so the listeners are registered once and kept
  let unsubscribe: Array<() => void> | null = null
  function ensureListeners(): void {
    if (unsubscribe) return
    unsubscribe = [
      window.electronAPI.onAIStreamChunk((chunk: AIStreamChunk) => {
        if (chunk.conversationId !== conversationId.value) return
        if (!isStreaming.value && !chunk.done) startStreaming(chunk.messageId)
        if (chunk.done) finishStreaming()
        else appendStreamContent(chunk.delta)
      }),
      window.electronAPI.onAIStreamError((event) => {
        if (event.conversationId === conversationId.value) setError(event.error)
      }),
      window.electronAPI.onAIToolRequest((request) => addToolRequest(request)),
      window.electronAPI.onAIToolRequestWithdrawn((event) => removeToolRequest(event.id)),
      window.electronAPI.onAIToolActivity((event) => {
        if (event.conversationId === conversationId.value) applyActivity(event)
      })
    ]
  }

  function cleanupListeners(): void {
    unsubscribe?.forEach((fn) => fn())
    unsubscribe = null
  }

  return {
    messages,
    isWaiting,
    isStreaming,
    streamingContent,
    streamingMessageId,
    streamingActivity,
    conversationId,
    showPanel,
    error,
    toolRequests,
    seen,
    focused,
    sticky,
    dismissed,
    runsChoice,
    queued,
    hasMessages,
    lastMessage,
    lastUserMessage,
    newConversation,
    ensureConversation,
    attachFocus,
    addSticky,
    removeChip,
    dismissAutomatic,
    setRunsChoice,
    markSeen,
    afterTurn,
    setQueued,
    setQueueSender,
    addUserMessage,
    startStreaming,
    appendStreamContent,
    applyActivity,
    getToolActivityForMessage,
    finishStreaming,
    cancelStreaming,
    setError,
    clearError,
    dropFailedTurn,
    clearMessages,
    addToolRequest,
    removeToolRequest,
    togglePanel,
    openPanel,
    closePanel,
    ensureListeners,
    cleanupListeners
  }
})

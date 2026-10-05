import { defineStore } from 'pinia'
import { ref, computed, watch, toRaw } from 'vue'
import { useProjectStore } from './projectStore'
import { useSettingsStore } from './settingsStore'
import { useDatabaseStore } from './databaseStore'
import type {
  SavedConversation,
  ToolActivityRow,
  RunRecord,
  MigrationCardState,
  AIAttachment,
  AIErrorInfo,
  AIMessage,
  AIStreamChunk,
  AttachmentChip,
  TableDescription,
  ToolActivityEvent,
  ToolRequest
} from '@shared/types'
import { toChip, type RunsChoice, type Seen } from '../assistant/context'

/** A run the assistant caused — its own execute_tinker, or the user's Run on an answer's block */

function newId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
}

export type { ToolActivityRow, RunRecord, MigrationCardState } from '@shared/types'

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
  // Migration cards outlive their tool call: Migrate and Roll back come later
  const migrations = ref<Record<string, MigrationCardState>>({})
  const turnMigrations = ref<string[]>([])
  const migrationsByMessage = ref<Record<string, string[]>>({})
  const migrationNotes = ref<string[]>([]) // what the user did on cards after their call returned
  const createdAt = ref(new Date().toISOString())
  // What each answer did: the runs of its turn (and later Run clicks), the tool group's open state
  const runsByMessage = ref<Record<string, RunRecord[]>>({})
  const turnRuns = ref<RunRecord[]>([]) // runs of the turn in progress, filed under the answer when it ends
  const toolGroupOpen = ref<Record<string, boolean>>({})
  const turnStartedAt = ref<number | null>(null) // for the answer's duration
  // An assistant run's code, shown read-only in a modal (from the Output header or a `line N` chip)
  const codeView = ref<{ code: string; model: string; line: number | null } | null>(null)
  // Table descriptions read for chips, by name; per project
  const schema = ref<Record<string, TableDescription>>({})
  const focusRequest = ref(0) // bumped by Ask and ⌘J; the panel focuses the composer
  const focusConsumed = ref(0) // the last request the panel acted on (it may mount after the bump)

  // What the composer will send besides the delta, and what the model has already seen
  const seen = ref<Seen>({ codeHash: null, runIds: [] })
  const focused = ref<AttachmentChip[]>([]) // from Ask or +, sent once
  const sticky = ref<AttachmentChip[]>([]) // file, request, log, dump: until ×
  const dismissed = ref<string[]>([]) // automatic chip ids × for this message
  const runsChoice = ref<RunsChoice>('latest')
  const queued = ref<{ text: string; prompt?: string } | null>(null) // one follow-up typed while a turn runs
  const restoredText = ref<string | null>(null) // a queued message handed back to the textarea after an error or Stop
  const draft = ref('') // the composer's text: in the store so it survives the column moving
  const sentSticky = ref<Record<string, string>>({}) // chip id → content hash the model already has
  // The store cannot call useAI, so the composable hands it one sender for the queue
  let queueSender: ((text: string, prompt?: string) => void) | null = null

  const hasMessages = computed(() => messages.value.length > 0)
  const lastMessage = computed(() => messages.value[messages.value.length - 1] ?? null)
  const lastUserMessage = computed(
    () => [...messages.value].reverse().find((m) => m.role === 'user') ?? null
  )

  function newConversation(): string {
    conversationId.value = newId('conv')
    createdAt.value = new Date().toISOString()
    messages.value = []
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    messageToolActivity.value = {}
    toolRequests.value = []
    runsByMessage.value = {}
    turnRuns.value = []
    migrations.value = {}
    turnMigrations.value = []
    migrationsByMessage.value = {}
    migrationNotes.value = []
    toolGroupOpen.value = {}
    turnStartedAt.value = null
    codeView.value = null
    schema.value = {}
    error.value = null
    isWaiting.value = false
    isStreaming.value = false
    seen.value = { codeHash: null, runIds: [] }
    focused.value = []
    sticky.value = []
    dismissed.value = []
    runsChoice.value = 'latest'
    queued.value = null
    restoredText.value = null
    sentSticky.value = {}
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
    prompt?: string,
    scope?: AIMessage['scope']
  ): AIMessage {
    const message: AIMessage = {
      id: newId('msg'),
      role: 'user',
      content,
      timestamp: new Date().toISOString(),
      attachments,
      ...(prompt ? { prompt } : {}),
      ...(scope ? { scope } : {})
    }
    messages.value.push(message)
    isWaiting.value = true
    streamingActivity.value = []
    turnStartedAt.value = Date.now()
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

  // Tables a committed write touched: they reload when the write reports back as done
  const pendingReloads = new Set<string>()
  function expectReload(table: string): void {
    pendingReloads.add(table)
  }
  function reloadAfterWrite(event: ToolActivityEvent): void {
    if (event.phase === 'call' || !event.toolName.endsWith('database_write')) return
    if (event.outcome !== 'ok' || pendingReloads.size === 0) return
    const db = useDatabaseStore()
    for (const table of pendingReloads) void db.reloadTable(table)
    pendingReloads.clear()
  }

  // One row per tool call; later phases update the row
  function applyActivity(event: ToolActivityEvent): void {
    reloadAfterWrite(event)
    const row = streamingActivity.value.find((r) => r.toolCallId === event.toolCallId)
    const now = Date.now()
    if (event.phase === 'call') {
      if (row) return
      streamingActivity.value.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
        summary: undefined,
        status: 'calling',
        outcome: undefined,
        at: now
      })
      return
    }
    const status = event.phase === 'error' ? 'error' : 'completed'
    if (row) {
      row.status = status
      row.summary = event.summary
      row.outcome = event.outcome
      row.doneAt = now
    } else {
      streamingActivity.value.push({
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        input: event.input,
        summary: event.summary,
        status,
        outcome: event.outcome,
        at: now,
        doneAt: now
      })
    }
  }

  function getToolActivityForMessage(messageId: string): ToolActivityRow[] {
    return messageToolActivity.value[messageId] || []
  }

  function finishStreaming(usage?: { tokens: number }): AIMessage | null {
    const id = streamingMessageId.value
    fileTurnMigrations(id)
    if (!id) {
      // a turn of tool calls only still ends the waiting state
      isWaiting.value = false
      turnRuns.value = []
      return null
    }
    const message: AIMessage = {
      id,
      role: 'assistant',
      content: streamingContent.value,
      timestamp: new Date().toISOString(),
      meta: {
        model: useSettingsStore().settings.ai.model,
        ms: turnStartedAt.value ? Date.now() - turnStartedAt.value : 0,
        ...(usage ? { tokens: usage.tokens } : {})
      }
    }
    messages.value.push(message)
    if (streamingActivity.value.length > 0) {
      messageToolActivity.value[id] = [...streamingActivity.value]
    }
    if (turnRuns.value.length > 0) runsByMessage.value[id] = [...turnRuns.value]
    turnRuns.value = []
    isStreaming.value = false
    isWaiting.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    flushQueue()
    return message
  }

  /**
   * A run the assistant caused: under its message when known, else under the turn in progress.
   * One that lands after the turn ended (Stop, an error, /new) belongs to no answer and is dropped.
   */
  function recordRun(record: RunRecord, messageId?: string): void {
    if (messageId) {
      runsByMessage.value[messageId] = [...(runsByMessage.value[messageId] ?? []), record]
    } else if (isWaiting.value || isStreaming.value) {
      turnRuns.value.push(record)
    }
  }

  function setToolGroupOpen(messageId: string, open: boolean): void {
    toolGroupOpen.value[messageId] = open
  }

  /** Before a Retry: the answer goes, with everything that hung off it */
  function removeAnswer(messageId: string): void {
    messages.value = messages.value.filter((m) => m.id !== messageId)
    delete messageToolActivity.value[messageId]
    delete runsByMessage.value[messageId]
    delete toolGroupOpen.value[messageId]
  }

  function showRunCode(code: string, model: string, line: number | null = null): void {
    codeView.value = { code, model, line }
  }
  function closeRunCode(): void {
    codeView.value = null
  }
  function setSchema(d: TableDescription): void {
    schema.value = { ...schema.value, [d.table]: d }
  }
  function requestFocus(): void {
    focusRequest.value++
  }
  function consumeFocus(): void {
    focusConsumed.value = focusRequest.value
  }

  // A follow-up typed during the turn goes out now that the turn ended cleanly
  function flushQueue(): void {
    if (queued.value && !error.value && queueSender) {
      const { text, prompt } = queued.value
      queued.value = null
      queueSender(text, prompt)
    }
  }

  // An error or Stop hands a queued message back to the textarea rather than sending it after the next turn
  function restoreQueued(): void {
    if (queued.value) {
      restoredText.value = queued.value.text
      queued.value = null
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
    delete sentSticky.value[id]
  }
  function markStickySent(id: string, hash: string): void {
    sentSticky.value[id] = hash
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
  function setQueued(item: { text: string; prompt?: string } | null): void {
    queued.value = item
  }
  function takeRestoredText(): string | null {
    const text = restoredText.value
    restoredText.value = null
    return text
  }
  function setQueueSender(fn: (text: string, prompt?: string) => void): void {
    queueSender = fn
  }

  function cancelStreaming(): void {
    fileTurnMigrations(null)
    isStreaming.value = false
    isWaiting.value = false
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    turnRuns.value = []
    toolRequests.value = []
    restoreQueued()
  }

  function setError(info: AIErrorInfo): void {
    fileTurnMigrations(null)
    error.value = info
    isWaiting.value = false
    isStreaming.value = false
    toolRequests.value = []
    restoreQueued()
  }

  function clearError(): void {
    error.value = null
  }

  // Before a retry: forget the failed assistant turn, keep the user's message
  function dropFailedTurn(): void {
    fileTurnMigrations(null)
    error.value = null
    streamingContent.value = ''
    streamingMessageId.value = null
    streamingActivity.value = []
    toolRequests.value = []
    isStreaming.value = false
    isWaiting.value = true
    turnStartedAt.value = Date.now()
  }

  function clearMessages(): void {
    newConversation()
  }

  function addToolRequest(request: ToolRequest): void {
    if (request.conversationId !== conversationId.value) return
    // A request that arrives after Stop or an error has nobody waiting for its answer
    if (!isWaiting.value && !isStreaming.value) return
    toolRequests.value.push(request)
    if (request.kind === 'migration' && request.migration) trackMigration(request)
  }

  /** The thread as it is kept on disk; null when there is nothing to keep */
  function snapshot(projectId: string): SavedConversation | null {
    if (!conversationId.value || messages.value.length === 0) return null
    const first = messages.value.find((m) => m.role === 'user')
    const title = (first?.content ?? '').split('\n')[0].trim().slice(0, 60) || 'Conversation'
    const plain = <T>(v: T): T => JSON.parse(JSON.stringify(toRaw(v)))
    return {
      id: conversationId.value,
      projectId,
      title,
      createdAt: createdAt.value,
      updatedAt: new Date().toISOString(),
      messages: plain(messages.value),
      toolActivity: plain(messageToolActivity.value),
      runs: plain(runsByMessage.value),
      migrations: plain(migrations.value),
      migrationsByMessage: plain(migrationsByMessage.value),
      toolGroupOpen: plain(toolGroupOpen.value),
      claudeCodeSession: null
    }
  }

  /** A saved thread back on screen: its calls ended with the app, so pending cards are expired */
  function restore(saved: SavedConversation): void {
    newConversation()
    conversationId.value = saved.id
    createdAt.value = saved.createdAt
    messages.value = saved.messages
    messageToolActivity.value = saved.toolActivity ?? {}
    runsByMessage.value = saved.runs ?? {}
    migrations.value = Object.fromEntries(
      Object.entries(saved.migrations ?? {}).map(([id, m]) => [
        id,
        { ...m, busy: false, state: m.state === 'pending' ? ('expired' as const) : m.state }
      ])
    )
    migrationsByMessage.value = saved.migrationsByMessage ?? {}
    toolGroupOpen.value = saved.toolGroupOpen ?? {}
  }

  const migrationsInTurn = computed(() => turnMigrations.value.map((id) => migrations.value[id]))
  function migrationsFor(messageId: string): MigrationCardState[] {
    return (migrationsByMessage.value[messageId] ?? []).map((id) => migrations.value[id])
  }
  function trackMigration(request: ToolRequest): void {
    for (const m of Object.values(migrations.value)) {
      if (
        m.conversationId === request.conversationId &&
        m.request.name === request.migration!.name &&
        (m.state === 'pending' || m.state === 'denied' || m.state === 'written')
      ) {
        m.state = 'replaced'
      }
    }
    migrations.value[request.id] = {
      id: request.id,
      conversationId: request.conversationId,
      projectPath: request.projectPath ?? '',
      request: request.migration!,
      state: 'pending',
      path: null,
      busy: false,
      result: null,
      error: null,
      output: null
    }
    turnMigrations.value.push(request.id)
  }
  /** The turn's cards go under its answer, or under the last message when it had no text */
  function fileTurnMigrations(messageId: string | null): void {
    const target = messageId ?? messages.value.at(-1)?.id ?? null
    if (target && turnMigrations.value.length) {
      migrationsByMessage.value[target] = [
        ...(migrationsByMessage.value[target] ?? []),
        ...turnMigrations.value
      ]
    }
    turnMigrations.value = []
  }
  function updateMigration(id: string, patch: Partial<MigrationCardState>): void {
    const m = migrations.value[id]
    if (m) Object.assign(m, patch)
  }
  const addMigrationNote = (line: string): void => {
    migrationNotes.value.push(line)
  }
  const clearMigrationNotes = (): void => {
    migrationNotes.value = []
  }
  function dropSchema(tables: string[]): void {
    schema.value = Object.fromEntries(
      Object.entries(schema.value).filter(([k]) => !tables.includes(k))
    )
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
    // Another project is another conversation: its chips, seen runs and queue mean nothing here
    const projectStore = useProjectStore()
    const stopProjectWatch = watch(
      () => projectStore.activeProjectId,
      (id, old) => {
        if (old === undefined || id === old) return
        const previous = conversationId.value
        newConversation()
        if (previous) {
          window.electronAPI.aiClearConversation(previous).catch(() => {})
        }
      }
    )
    unsubscribe = [
      stopProjectWatch,
      window.electronAPI.onAIStreamChunk((chunk: AIStreamChunk) => {
        if (chunk.conversationId !== conversationId.value) return
        if (!isStreaming.value && !chunk.done) startStreaming(chunk.messageId)
        if (chunk.done) finishStreaming(chunk.usage)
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
    runsByMessage,
    migrations,
    snapshot,
    restore,
    createdAt,
    migrationsInTurn,
    migrationsFor,
    updateMigration,
    migrationNotes,
    addMigrationNote,
    clearMigrationNotes,
    dropSchema,
    turnRuns,
    toolGroupOpen,
    turnStartedAt,
    codeView,
    schema,
    focusRequest,
    focusConsumed,
    seen,
    focused,
    sticky,
    dismissed,
    runsChoice,
    queued,
    restoredText,
    draft,
    sentSticky,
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
    takeRestoredText,
    markStickySent,
    setQueueSender,
    addUserMessage,
    startStreaming,
    appendStreamContent,
    applyActivity,
    getToolActivityForMessage,
    finishStreaming,
    recordRun,
    setToolGroupOpen,
    removeAnswer,
    showRunCode,
    closeRunCode,
    setSchema,
    expectReload,
    requestFocus,
    consumeFocus,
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

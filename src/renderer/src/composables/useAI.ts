import { ref, computed, toRaw, watch } from 'vue'
import { useAIStore } from '../stores/aiStore'
import { useConversationsStore } from '../stores/conversationsStore'
import { useSessionStore, errorResult } from '../stores/sessionStore'
import { useHttpStore } from '../stores/httpStore'
import { useFileStore } from '../stores/fileStore'
import { useProjectStore } from '../stores/projectStore'
import { notify } from '../stores/noticeStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useHistoryStore } from '../stores/historyStore'
import { useUIStore } from '../stores/uiStore'
import { useDatabaseStore } from '../stores/databaseStore'
import { parseStageable } from '@shared/sqlStage'
import { useClaudeCodePermissionsModal } from './useClaudeCodePermissionsModal'
import { useConfirm } from './useConfirm'
import {
  type DiskFileResult,
  EDIT_FIRST_MESSAGE,
  type AIAttachment,
  type DbToolContext,
  type TableDescription,
  type AttachmentChip,
  type DebuggerEvent,
  type ExecutionResult,
  type HttpRequest,
  type PailLogEntry,
  type Project,
  type MigrationAnswer,
  type MigrationRunResult,
  type ToolAnswer,
  type WriteRequest
} from '@shared/types'
import {
  boundedJson,
  contextDelta,
  hashCode,
  dumpAttachment,
  earlierRunsAttachment,
  fileAttachment,
  logAttachment,
  requestAttachment,
  tableAttachment,
  toChip
} from '../assistant/context'
import { tablesIn } from '@shared/sql'
import { migrationGated } from '@shared/migration'

// One queue for the whole app: every useAI() caller describes through it
let describeQueue: Promise<unknown> = Promise.resolve()
// Write cards being answered (Stage loads the grid first)
const answering = new Set<string>()

const MESSAGE_BINARY_BYTES = 20 * 1024 * 1024

export function useAI() {
  const aiStore = useAIStore()
  const sessionStore = useSessionStore()
  const httpStore = useHttpStore()
  const fileStore = useFileStore()
  const projectStore = useProjectStore()
  const settingsStore = useSettingsStore()
  const historyStore = useHistoryStore()
  const uiStore = useUIStore()
  const databaseStore = useDatabaseStore()
  const claudeCodePermissionsModal = useClaudeCodePermissionsModal()

  // The store keeps the IPC listeners for the app's lifetime; several components call useAI()
  aiStore.ensureListeners()
  // Threads per project: saved after each turn, the project's latest back on open
  void useConversationsStore().ensure()
  // The queued follow-up is sent by the store when a turn ends; every caller sends the same way
  aiStore.setQueueSender((text, prompt) => void sendMessage(text, prompt))

  const session = computed(() =>
    projectStore.activeProject ? sessionStore.getSession(projectStore.activeProject.id) : null
  )

  // The chips the composer shows: the delta minus what the user dismissed, then what they focused and pinned
  const chips = computed<AttachmentChip[]>(() => {
    const auto = contextDelta(
      aiStore.seen,
      {
        code: session.value?.code ?? '',
        runs: session.value?.runLog ?? [],
        selection: uiStore.selection,
        schema: schemaTables.value
          .map((name) => aiStore.schema[name])
          .filter((d): d is TableDescription => !!d)
      },
      aiStore.runsChoice
    ).filter((c) => !aiStore.dismissed.includes(c.id))
    // a table pinned from + table… is not shown twice
    // what was done on migration cards since the last message
    if (aiStore.migrationNotes.length && !aiStore.dismissed.includes('migrations')) {
      auto.push(toChip({ kind: 'migrations', lines: [...aiStore.migrationNotes] }, true))
    }
    const pinned = new Set(aiStore.sticky.map((c) => c.id))
    return [...auto.filter((c) => !pinned.has(c.id)), ...aiStore.focused, ...aiStore.sticky]
  })

  // The tables in play: the open table tab and the tables its foreign keys point at, while the drawer is open
  const schemaTables = computed<string[]>(() => {
    const tab = databaseStore.tableTab
    if (!databaseStore.isOpen || !tab) return []
    const out = [tab.table]
    for (const fk of tab.foreignKeys.values()) {
      if (!out.includes(fk.referencedTable)) out.push(fk.referencedTable)
    }
    return out
  })

  /**
   * One table's description through the drawer's readers, kept in the store. Describes run one
   * at a time (each is two runner calls): the drawer's own loads share the runner's pool of five.
   */
  function describeTable(name: string): Promise<TableDescription | null> {
    const cached = aiStore.schema[name]
    if (cached) return Promise.resolve(cached)
    // the connection as it is now: a describe that finishes on another one is dropped
    const key = contextKey.value
    const next = describeQueue.then(() => readDescription(name, key))
    describeQueue = next.catch(() => null)
    return next
  }
  async function readDescription(name: string, key: string): Promise<TableDescription | null> {
    const cached = aiStore.schema[name]
    if (cached) return cached
    const ctx = databaseStore.connectionContext
    if (!ctx || contextKey.value !== key) return null
    try {
      const [columns, foreignKeys] = await Promise.all([
        window.electronAPI.databaseGetColumns(
          ctx.projectPath,
          name,
          ctx.ssh,
          ctx.connection,
          ctx.database
        ),
        window.electronAPI.databaseGetForeignKeys(
          ctx.projectPath,
          name,
          ctx.ssh,
          ctx.connection,
          ctx.database
        )
      ])
      const info = databaseStore.tables.find((t) => t.name === name)
      const d: TableDescription = {
        table: name,
        columns,
        foreignKeys,
        rowCount: info?.rowCount ?? null,
        timestamps: info?.timestamps ?? []
      }
      if (contextKey.value !== key) return null
      aiStore.setSchema(d)
      return d
    } catch {
      return null
    }
  }
  // Descriptions belong to one connection: another project, connection or database forgets them
  const contextKey = computed(() => JSON.stringify(databaseStore.connectionContext ?? null))
  watch(contextKey, () => {
    aiStore.schema = {}
  })

  // Descriptions the automatic chips need, read once each
  const describing = new Set<string>()
  watch(
    schemaTables,
    (names) => {
      for (const name of names) {
        if (aiStore.schema[name] || describing.has(name)) continue
        describing.add(name)
        void describeTable(name).finally(() => describing.delete(name))
      }
    },
    { immediate: true }
  )

  /** `+ table…`: a sticky chip with the table's shape */
  async function attachTable(name: string): Promise<void> {
    const d = await describeTable(name)
    if (!d) {
      notify({ kind: 'warning', scope: 'assistant', message: `${name} could not be described` })
      return
    }
    aiStore.addSticky(tableAttachment(d))
  }

  function toRelative(path: string): string {
    const root = projectStore.activeProject?.path
    return root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path
  }

  async function attachFile(path: string): Promise<void> {
    const open = fileStore.openFiles.find((f) => f.path === path)
    if (open) return aiStore.addSticky(fileAttachment(toRelative(path), open.content))
    const read = await window.electronAPI.readFile(path)
    if (!read.editable) {
      notify({
        kind: 'warning',
        scope: 'assistant',
        message: `${toRelative(path)} cannot be attached (binary, too large or unreadable)`
      })
      return
    }
    aiStore.addSticky(fileAttachment(toRelative(path), read.content))
  }
  const attachRequest = (r: HttpRequest) => aiStore.addSticky(requestAttachment(r))
  const attachLog = (e: PailLogEntry) => aiStore.addSticky(logAttachment(e))
  const attachDump = (e: DebuggerEvent) => aiStore.addSticky(dumpAttachment(e))
  /**
   * Files the user picked or dropped, read in main (diskFiles.ts): each one read becomes a chip for
   * the next message; the refused ones are named in one notice
   */
  function attachRead(results: DiskFileResult[]): void {
    const refused: string[] = []
    // images and PDFs already on the next message: one request carries at most 20 MB of them
    const binaryBytes = (a: AIAttachment) => (a.kind === 'image' || a.kind === 'pdf' ? a.bytes : 0)
    let carried = aiStore.focused.reduce((n, c) => n + binaryBytes(c.attachment), 0)
    for (const r of results) {
      if (!r.ok) {
        refused.push(`${r.name} (${r.reason})`)
        continue
      }
      const bytes = binaryBytes(r.attachment)
      if (carried + bytes > MESSAGE_BINARY_BYTES) {
        const name = 'name' in r.attachment ? r.attachment.name : r.path
        refused.push(`${name} (over 20 MB in one message)`)
        continue
      }
      carried += bytes
      aiStore.attachFocus(r.attachment)
    }
    if (refused.length) {
      notify({
        kind: 'warning',
        scope: 'assistant',
        message: `Not attached: ${refused.join(', ')}`
      })
    }
  }

  /** Files dropped on the composer: the preload resolves them to their paths, main reads them */
  async function attachDroppedFiles(files: File[]): Promise<void> {
    if (!files.length) return
    // a file dragged from a browser or an app has no path on disk: say so instead of losing it
    const pathless: DiskFileResult[] = files
      .filter((f) => !window.electronAPI.getPathForFile(f))
      .map((f) => ({
        path: '',
        ok: false,
        name: f.name,
        reason: 'not a file on disk: save it first'
      }))
    attachRead([...(await window.electronAPI.readDroppedFiles(files)), ...pathless])
  }

  /** The + menu's From disk…: the dialog and the read both happen in main */
  async function attachFromDisk(): Promise<void> {
    attachRead(await window.electronAPI.pickAndReadAttachments())
  }

  function attachEarlierRuns(): void {
    const inDelta = (session.value?.runLog ?? []).map((r) => r.runId)
    aiStore.attachFocus(
      earlierRunsAttachment(historyStore.entries, [...inDelta, ...aiStore.seen.runIds])
    )
  }

  /** Sticky files are read again so edits are current; a file that is gone leaves the chips with a notice */
  // What freshen() decided the model now has; recorded once the message is on its way
  let sent: [string, string][] = []
  async function freshen(current: AttachmentChip[]): Promise<AIAttachment[]> {
    const out: AIAttachment[] = []
    sent = []
    for (const chip of current) {
      const a = chip.attachment
      if (a.kind === 'file') {
        // FileService never throws; a placeholder (editable: false) means the file is gone or unreadable
        const root = projectStore.activeProject?.path ?? ''
        const read = await window.electronAPI.readFile(`${root}/${a.path}`)
        if (!read.editable) {
          aiStore.removeChip(chip.id)
          notify({
            kind: 'warning',
            scope: 'assistant',
            message: `${a.path} could not be read and was detached`
          })
          continue
        }
        const fresh = fileAttachment(a.path, read.content)
        const hash = hashCode(read.content)
        if (aiStore.sentSticky[chip.id] === hash && fresh.kind === 'file') {
          out.push({ ...fresh, content: '', unchanged: true })
        } else {
          out.push(fresh)
          sent.push([chip.id, hash])
        }
      } else if (a.kind === 'result') {
        out.push({ ...a, json: boundedJson(a.block) })
      } else if (a.kind === 'table' && chip.sticky && aiStore.sentSticky[chip.id]) {
        out.push({ ...a, columns: [], foreignKeys: [], unchanged: true })
      } else if ((a.kind === 'request' || a.kind === 'dump') && aiStore.sentSticky[chip.id]) {
        // The model already has the body; a line is enough to keep it in mind
        out.push(
          a.kind === 'request'
            ? {
                ...a,
                request: { ...a.request, requestBody: null, responseBody: null },
                unchanged: true
              }
            : { ...a, event: { ...a.event, content: '' }, unchanged: true }
        )
      } else {
        out.push(a)
        if (chip.sticky) sent.push([chip.id, 'sent'])
      }
    }
    return out
  }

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
   * Send a message to the AI
   */
  async function sendMessage(content: string, prompt?: string): Promise<void> {
    // A thread still loading (start, project switch, History) is the one this message belongs to
    await useConversationsStore().settled()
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

    // A first message mints the conversation; the chips attached before it stay
    aiStore.ensureConversation()

    const conversationId = aiStore.ensureConversation()
    const attachments = await freshen(chips.value)
    // Docked in the drawer: the model reads this message in the database scope
    const scope = databaseStore.assistantDock === 'drawer' ? ('database' as const) : undefined
    aiStore.addUserMessage(content, attachments, prompt, scope)
    if (attachments.some((a) => a.kind === 'migrations')) aiStore.clearMigrationNotes()
    loginCommand.value = null
    // The model sees this code and these runs with this message, so the next one carries only what
    // is new — marked now, not when the turn ends: ai:sendMessage resolves only when the whole
    // turn is over, and a queued follow-up or a /new in between must not read stale chips
    const before = {
      seen: { ...aiStore.seen, runIds: [...aiStore.seen.runIds] },
      focused: [...aiStore.focused],
      dismissed: [...aiStore.dismissed],
      runsChoice: aiStore.runsChoice
    }
    const code = attachments.find((a) => a.kind === 'code')
    const runs = attachments.find((a) => a.kind === 'runs')
    aiStore.markSeen(
      code?.kind === 'code' ? code.hash : null,
      runs?.kind === 'runs' ? runs.runs.map((r) => r.runId) : []
    )
    aiStore.afterTurn()
    for (const [id, hash] of sent) aiStore.markStickySent(id, hash)
    const dispatched = await dispatch()
    // The IPC itself failed (not the model): nothing was seen; a /new meanwhile owns the new state
    if (!dispatched && aiStore.conversationId === conversationId) {
      aiStore.seen = before.seen
      aiStore.focused = before.focused
      aiStore.dismissed = before.dismissed
      aiStore.runsChoice = before.runsChoice
    }
  }

  /** While a turn runs, one follow-up (a question or a slash action) waits; it goes when the turn ends cleanly */
  function sendOrQueue(text: string, prompt?: string): void {
    if (aiStore.isWaiting || aiStore.isStreaming)
      aiStore.setQueued({ text, ...(prompt ? { prompt } : {}) })
    else void sendMessage(text, prompt)
  }

  /**
   * The database the model's tools may read: the drawer's connection when it has one, else the
   * project's default. Main checks that it is about the same project.
   */
  function databaseContext(): DbToolContext | undefined {
    const ctx = databaseStore.connectionContext
    if (ctx) {
      return JSON.parse(
        JSON.stringify({
          projectPath: ctx.projectPath,
          ssh: ctx.ssh,
          connection: ctx.connection,
          database: ctx.database
        })
      )
    }
    const path = projectStore.activeProject?.path
    return path ? { projectPath: path } : undefined
  }

  /** Send the conversation as it stands to the main process; false when it could not be sent. */
  async function dispatch(): Promise<boolean> {
    try {
      // Reactive objects cannot cross IPC
      const plainMessages = JSON.parse(JSON.stringify(toRaw(aiStore.messages)))
      await window.electronAPI.aiSendMessage(
        aiStore.conversationId!,
        plainMessages,
        projectStore.activeProject?.path,
        databaseContext()
      )
      return true
    } catch (error) {
      aiStore.setError({
        kind: 'unknown',
        message: error instanceof Error ? error.message : 'Failed to send message',
        provider: settingsStore.settings.ai.provider
      })
      return false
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
    // The path is the model's: it stays inside the project
    if (relativePath.includes('..') || relativePath.startsWith('/')) {
      notify({
        kind: 'error',
        scope: 'assistant',
        message: `${relativePath} is outside the project`
      })
      return { success: false, error: 'Path outside the project' }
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
  /** The current thread is saved first; it stays in History */
  function newConversation(): void {
    void useConversationsStore().startNew()
  }

  /**
   * Clear all messages
   */
  function clearMessages(): void {
    clearBackendConversation()
    aiStore.clearMessages()
  }

  /**
   * A run the assistant caused — its execute_tinker, or the user's Run on an answer's block:
   * through the session so every panel updates, marked as the assistant's, recorded under its
   * message (or the turn in progress), saved to History. Null when no project is open.
   */
  async function runCode(
    code: string,
    messageId?: string,
    project: Project | null = projectStore.activeProject,
    // The model's own run: its result goes back as the tool's answer, so the next delta skips it.
    // A Run the user clicked on a block is nobody's answer; the next message carries it
    toolAnswer = false
  ): Promise<ExecutionResult | null> {
    if (!project) {
      notify({ kind: 'warning', scope: 'assistant', message: 'Open a project to run code' })
      return null
    }
    const projectId = project.id
    const projectPath = project.path
    const source = { kind: 'assistant' as const, code, model: settingsStore.settings.ai.model }
    const record = (result: ExecutionResult): ExecutionResult => {
      result.source = source
      sessionStore.setResult(projectId, result)
      if (toolAnswer) aiStore.markSeen(null, [result.runId])
      aiStore.recordRun({ runId: result.runId, code, result }, messageId)
      return result
    }

    let session = sessionStore.getOrCreateSession(projectId)
    if (!session.sessionId) {
      try {
        sessionStore.setSessionId(projectId, await window.electronAPI.startSession(projectPath))
        session = sessionStore.getSession(projectId)!
      } catch (error) {
        return record(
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
      record(result)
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
      return result
    } catch (error) {
      return record(errorResult(error instanceof Error ? error.message : 'Execution failed'))
    } finally {
      sessionStore.setExecuting(projectId, false)
    }
  }

  /** The project a request was about, even if the user has switched since */
  function projectOf(request: { projectPath?: string }): Project | null {
    return request.projectPath
      ? (projectStore.projects.find((p) => p.path === request.projectPath) ?? null)
      : projectStore.activeProject
  }

  /**
   * Approve a run request: run it, then hand the whole result to the model.
   */
  async function approveRun(requestId: string): Promise<void> {
    const request = aiStore.toolRequests.find((r) => r.id === requestId)
    if (!request) return
    aiStore.removeToolRequest(requestId)
    const code = typeof request.input.code === 'string' ? request.input.code : ''
    const result = await runCode(code, undefined, projectOf(request), true)
    await finishRun(requestId, result ?? errorResult('No project is open for this run'))
  }

  /**
   * Edit first: the code goes to the editor for the user to change and run; the model is told
   * to wait for the next message. Code already in the editor is not replaced without asking.
   */
  async function editFirst(requestId: string): Promise<void> {
    const request = aiStore.toolRequests.find((r) => r.id === requestId)
    if (!request) return
    const project = projectOf(request)
    if (!project) return
    const code = typeof request.input.code === 'string' ? request.input.code : ''
    const current = sessionStore.getSession(project.id)?.code ?? ''
    if (
      current.trim() &&
      !(await useConfirm().ask({
        title: 'Replace the code?',
        message: "Edit first puts the assistant's code in the editor in place of what is there.",
        confirmLabel: 'Replace'
      }))
    ) {
      return
    }
    sessionStore.updateCode(project.id, code)
    answerPermission(requestId, { behavior: 'deny', message: EDIT_FIRST_MESSAGE })
  }

  /** Retry on an answer: the last one goes, with its tool group and runs, and the question is sent again */
  async function retryAnswer(messageId: string): Promise<void> {
    if (aiStore.isWaiting || aiStore.isStreaming) return
    const last = aiStore.lastMessage
    if (!last || last.id !== messageId || last.role !== 'assistant') return
    aiStore.removeAnswer(messageId)
    aiStore.dropFailedTurn()
    loginCommand.value = null
    await dispatch()
  }

  /** Insert from an answer: the editor puts it at the cursor */
  function insertCode(code: string): void {
    uiStore.requestInsert(code, 'cursor')
  }

  /** Replace from an answer: the block becomes the editor's code (one undoable edit) */
  function replaceCode(code: string): void {
    uiStore.requestInsert(code, 'all')
  }

  function finishRun(requestId: string, result: ExecutionResult): Promise<void> {
    return window.electronAPI.aiResolveToolResult(requestId, JSON.parse(JSON.stringify(result)))
  }

  /**
   * A write card's answer. Stage puts the statement in the table's tab as pending edits first;
   * Commit lets main run it, and the table reloads when the write reports back.
   */
  async function answerWrite(
    requestId: string,
    answer: 'commit' | 'stage' | 'deny'
  ): Promise<void> {
    const request = aiStore.toolRequests.find((r) => r.id === requestId)
    const write = request?.write
    // a card is answered once: a second press while Stage loads the grid does nothing
    if (!request || !write || answering.has(requestId)) return
    if (answer === 'deny') return denyRequest(requestId)
    if (answer === 'stage') {
      answering.add(requestId)
      try {
        await stageWrite(requestId, write)
      } finally {
        answering.delete(requestId)
      }
      return
    }
    if (write.table) aiStore.expectReload(write.table)
    answerPermission(requestId, { behavior: 'commit' })
  }

  async function stageWrite(requestId: string, write: WriteRequest): Promise<void> {
    const table = write.table
    const description = table ? await describeTable(table) : null
    const pk = description?.columns.filter((c) => c.isPrimary) ?? []
    const staged = pk.length === 1 ? parseStageable(write.sql, pk[0].name) : null
    // the grid shows what the statement names; that must be what the dry run changed
    const keys = staged ? new Set(staged.keys.map(String)).size : 0
    if (!staged || keys !== write.affected) {
      notify({
        kind: 'warning',
        scope: 'assistant',
        message: 'This change cannot be staged in the grid'
      })
      return
    }
    const count = await databaseStore.stageWrite(staged)
    answerPermission(requestId, { behavior: 'stage' })
    if (count < keys) {
      notify({
        kind: 'warning',
        scope: 'database',
        message: `Staged ${count} of ${keys} rows; the rest are not on the page`
      })
    }
  }

  function answerPermission(requestId: string, answer: ToolAnswer): void {
    aiStore.removeToolRequest(requestId)
    window.electronAPI.aiAnswerToolRequest(requestId, answer)
  }

  // Migration cards: the pending one answers its tool call; Migrate and Roll back work after it.
  // Every action uses the connection the card was proposed for, and none leaves a card busy
  const failure = (e: unknown) => (e instanceof Error ? e.message : String(e))
  const plainCtx = (ctx: DbToolContext): DbToolContext => JSON.parse(JSON.stringify(toRaw(ctx)))

  async function answerMigration(
    id: string,
    action: 'writeAndMigrate' | 'write' | 'openInEditor' | 'deny'
  ): Promise<void> {
    const card = aiStore.migrations[id]
    if (!card || card.state !== 'pending' || card.busy) return
    if (action === 'deny') {
      aiStore.updateMigration(id, { state: 'denied' })
      return denyRequest(id)
    }
    aiStore.updateMigration(id, { busy: true, error: null })
    let path: string
    try {
      path = await window.electronAPI.migrationWrite({
        conversationId: card.conversationId,
        ctx: plainCtx(card.request.context),
        name: card.request.name,
        source: card.request.source,
        replaces: card.request.replacesFile
      })
    } catch (e) {
      aiStore.updateMigration(id, { busy: false, error: failure(e) })
      return
    }
    aiStore.updateMigration(id, { state: 'written', path })
    if (action === 'openInEditor') {
      void fileStore.openFile(`${card.request.context.projectPath}/${path}`)
      aiStore.updateMigration(id, { busy: false, result: 'open in the editor' })
      return answerPermission(id, { behavior: 'migration', answer: { outcome: 'editing', path } })
    }
    if (action === 'write') {
      aiStore.updateMigration(id, { busy: false, result: 'written' })
      return answerPermission(id, { behavior: 'migration', answer: { outcome: 'written', path } })
    }
    let answer: MigrationAnswer = { outcome: 'written', path }
    try {
      const r = await runMigrate(id)
      if (r?.status === 'migrated') answer = { outcome: 'migrated', path, ms: r.ms }
      else if (r?.status === 'failed') {
        answer = { outcome: 'migrateFailed', path, error: r.error, output: r.output }
      }
    } catch (e) {
      aiStore.updateMigration(id, { error: failure(e) })
    } finally {
      aiStore.updateMigration(id, { busy: false })
    }
    answerPermission(id, { behavior: 'migration', answer })
  }

  /** ⌘↵ on a pending card: Preview SQL when it was held, else write and run where allowed */
  function migrationPrimary(id: string): Promise<void> {
    const card = aiStore.migrations[id]
    if (!card) return Promise.resolve()
    if (card.request.held && !migrationGated(card.request)) return previewMigration(id)
    return answerMigration(id, migrationGated(card.request) ? 'write' : 'writeAndMigrate')
  }

  /** Preview SQL: the user asked, so main runs the preview whatever the file holds */
  async function previewMigration(id: string): Promise<void> {
    const card = aiStore.migrations[id]
    if (!card || card.busy || card.state !== 'pending') return
    aiStore.updateMigration(id, { busy: true, error: null })
    try {
      const p = await window.electronAPI.migrationPreview(
        plainCtx(card.request.context),
        card.request.source
      )
      aiStore.updateMigration(id, {
        request: {
          ...card.request,
          sql: p.sql,
          previewMs: p.ms,
          previewNote: p.note,
          driver: p.driver ?? card.request.driver,
          held: p.held
        }
      })
    } catch (e) {
      aiStore.updateMigration(id, { error: failure(e) })
    } finally {
      aiStore.updateMigration(id, { busy: false })
    }
  }

  /** Throws when the IPC call does; callers keep the card from staying busy */
  async function runMigrate(id: string): Promise<MigrationRunResult | null> {
    const card = aiStore.migrations[id]
    if (!card?.path) return null
    const r = await window.electronAPI.migrationMigrate(
      plainCtx(card.request.context),
      card.path,
      card.request.source
    )
    if (r.status === 'migrated') {
      aiStore.updateMigration(id, {
        state: 'migrated',
        result: `migrated in ${r.ms} ms`,
        error: null,
        output: null
      })
      afterSchemaChange(card.request.sql)
    } else if (r.status === 'changed') {
      aiStore.updateMigration(id, {
        request: {
          ...card.request,
          source: r.source,
          sql: r.sql,
          previewNote: r.previewNote,
          held: r.held
        },
        result: 'this is the SQL of the file as it is now. Migrate again to run it',
        error: null
      })
    } else if (r.status === 'failed') {
      aiStore.updateMigration(id, { error: r.error, output: r.output })
    } else if (r.status === 'refused') {
      aiStore.updateMigration(id, { error: r.reason })
    }
    return r
  }

  async function migrateCard(id: string): Promise<void> {
    const card = aiStore.migrations[id]
    if (!card || card.busy || (card.state !== 'written' && card.state !== 'rolledBack')) return
    aiStore.updateMigration(id, { busy: true, error: null, output: null })
    try {
      const r = await runMigrate(id)
      if (r?.status === 'migrated') aiStore.addMigrationNote(`${card.path} migrated`)
    } catch (e) {
      aiStore.updateMigration(id, { error: failure(e) })
    } finally {
      aiStore.updateMigration(id, { busy: false })
    }
  }

  async function rollbackCard(id: string): Promise<void> {
    const card = aiStore.migrations[id]
    if (!card?.path || card.busy || card.state !== 'migrated') return
    aiStore.updateMigration(id, { busy: true, error: null, output: null })
    try {
      const r = await window.electronAPI.migrationRollback(
        plainCtx(card.request.context),
        card.path
      )
      if (r.status === 'rolledBack') {
        aiStore.updateMigration(id, { state: 'rolledBack', result: `rolled back in ${r.ms} ms` })
        aiStore.addMigrationNote(`${card.path} rolled back`)
        afterSchemaChange(card.request.sql)
      } else if (r.status === 'failed') {
        aiStore.updateMigration(id, { error: r.error, output: r.output })
      } else if (r.status === 'refused') {
        aiStore.updateMigration(id, { error: r.reason })
      }
    } catch (e) {
      aiStore.updateMigration(id, { error: failure(e) })
    } finally {
      aiStore.updateMigration(id, { busy: false })
    }
  }

  function openMigration(id: string): void {
    const card = aiStore.migrations[id]
    if (card?.path) void fileStore.openFile(`${card.request.context.projectPath}/${card.path}`)
  }

  /** The tables the SQL names: the drawer reads them again and the model's descriptions go */
  function afterSchemaChange(sql: string[]): void {
    const tables = [...new Set(sql.flatMap((s) => tablesIn(s)))]
    aiStore.dropSchema(tables)
    void databaseStore.loadTables()
    for (const t of tables) void databaseStore.reloadTable(t)
  }

  function denyRequest(requestId: string): void {
    answerPermission(requestId, { behavior: 'deny' })
  }

  return {
    answerMigration,
    previewMigration,
    migrationPrimary,
    migrateCard,
    rollbackCard,
    openMigration,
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

    // Context
    chips,
    attachFile,
    attachFromDisk,
    attachDroppedFiles,
    attachRequest,
    attachLog,
    attachDump,
    attachEarlierRuns,
    attachTable,
    describeTable,
    schemaTables,
    removeChip: (id: string) => aiStore.removeChip(id),

    // Actions
    sendMessage,
    sendOrQueue,
    cancelStream,
    applyToEditor,
    applyToFile,
    testConnection,
    newConversation,
    clearMessages,
    approveRun,
    answerWrite,
    runCode,
    editFirst,
    retryAnswer,
    insertCode,
    replaceCode,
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

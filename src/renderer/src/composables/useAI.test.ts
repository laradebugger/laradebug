import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useAI } from './useAI'
import { useAIStore } from '../stores/aiStore'
import { useProjectStore } from '../stores/projectStore'
import { useNoticeStore } from '../stores/noticeStore'
import { useSessionStore, errorResult } from '../stores/sessionStore'
import { useSettingsStore } from '../stores/settingsStore'
import { useUIStore } from '../stores/uiStore'
import { useDatabaseStore } from '../stores/databaseStore'
import { newTableTab } from '../stores/database/tabs'
import { useConfirm } from './useConfirm'
import {
  EDIT_FIRST_MESSAGE,
  type MigrationRequest,
  type MigrationRunResult,
  type ToolRequest
} from '@shared/types'

const api = {
  onAIStreamChunk: vi.fn(() => () => {}),
  onAIStreamError: vi.fn(() => () => {}),
  onAIToolRequest: vi.fn(() => () => {}),
  onAIToolRequestWithdrawn: vi.fn(() => () => {}),
  onAIToolActivity: vi.fn(() => () => {}),
  aiResolveToolResult: vi.fn(async () => {}),
  aiAnswerToolRequest: vi.fn(async () => {}),
  addRunHistory: vi.fn(async (_p: string, e: Record<string, unknown>) => ({
    id: 'h',
    timestamp: 't',
    ...e
  })),
  startSession: vi.fn(async () => 'sess-1'),
  executeCode: vi.fn(async () => ({
    status: 'ok',
    resultMode: 'all',
    blocks: [],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    runId: 'run_test',
    source: { kind: 'user' },
    exitCode: 0,
    executionTime: 5,
    output: ''
  })),
  platform: 'darwin'
}

function runRequest(projectPath?: string): ToolRequest {
  return {
    id: 'run-1',
    conversationId: 'c1',
    kind: 'run',
    toolName: 'execute_tinker',
    input: { code: '1 + 1' },
    canAlwaysAllow: false,
    description: 'Run PHP in Tinker',
    projectPath
  }
}

describe('useAI.approveRun', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as unknown as typeof window.electronAPI
  })

  it('answers the model with an error instead of freezing when no project is open', async () => {
    const aiStore = useAIStore()
    aiStore.conversationId = 'c1'
    aiStore.isWaiting = true
    aiStore.addToolRequest(runRequest('/gone'))
    const { approveRun } = useAI()

    await approveRun('run-1')

    expect(api.executeCode).not.toHaveBeenCalled()
    expect(api.aiResolveToolResult).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'error', stderr: expect.stringMatching(/No project/) })
    )
    expect(aiStore.toolRequests).toEqual([])
  })

  it('runs in the project the request came from, not the active one', async () => {
    const projectStore = useProjectStore()
    projectStore.projects = [
      { id: 'a', name: 'A', path: '/a', lastOpened: '' },
      { id: 'b', name: 'B', path: '/b', lastOpened: '' }
    ]
    projectStore.setActiveProject(projectStore.projects[1])
    const aiStore = useAIStore()
    aiStore.conversationId = 'c1'
    aiStore.isWaiting = true
    aiStore.addToolRequest(runRequest('/a'))
    const { approveRun } = useAI()

    await approveRun('run-1')

    expect(api.startSession).toHaveBeenCalledWith('/a')
    expect(api.executeCode).toHaveBeenCalledWith('sess-1', '1 + 1', expect.anything())
    expect(api.aiResolveToolResult).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({ status: 'ok' })
    )
  })
})

describe('useAI.applyToFile', () => {
  it('refuses a path that leaves the project without writing', async () => {
    const writeFile = vi.fn(async () => ({ success: true }))
    window.electronAPI = { ...api, writeFile } as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    const { applyToFile } = useAI()
    expect((await applyToFile('../other/x.php', 'x')).success).toBe(false)
    expect((await applyToFile('/etc/hosts', 'x')).success).toBe(false)
    expect(writeFile).not.toHaveBeenCalled()
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('reports success and failure as assistant notices', async () => {
    const notices = useNoticeStore()
    const apiWithWrite = api as unknown as Record<string, unknown>
    apiWithWrite.writeFile = vi.fn().mockResolvedValue({ success: true })
    await useAI().applyToFile('app/Models/User.php', 'code')
    expect(notices.notices[0]).toMatchObject({
      kind: 'success',
      scope: 'assistant',
      message: 'Written to app/Models/User.php'
    })
    apiWithWrite.writeFile = vi.fn().mockResolvedValue({ success: false, error: 'EACCES' })
    await useAI().applyToFile('app/Models/User.php', 'code')
    const err = notices.notices.find((n) => n.kind === 'error')!
    expect(err.message).toBe('Could not write app/Models/User.php: EACCES')
    expect(err.action?.label).toBe('Retry')
  })
})

describe('useAI send pipeline', () => {
  const send = {
    aiSendMessage: vi.fn(async () => {}),
    readFile: vi.fn(),
    startSession: vi.fn(async () => 'sess-1'),
    executeCode: vi.fn(async () => ({
      runId: 'run_assistant',
      source: { kind: 'user' },
      status: 'ok',
      resultMode: 'all',
      blocks: [],
      exception: null,
      parseError: null,
      notices: [],
      sqlQueries: [],
      httpRequests: [],
      stderr: '',
      exitCode: 0,
      executionTime: 5,
      output: ''
    })),
    aiResolveToolResult: vi.fn(async () => {}),
    platform: 'linux'
  }
  const listener = () => () => {}
  const read = (content: string, editable = true) => ({
    content,
    encoding: 'utf-8',
    size: content.length,
    editable
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    send.aiSendMessage.mockClear()
    send.readFile.mockReset()
    window.electronAPI = new Proxy(send, {
      get: (t, k: string) =>
        k in t ? t[k as keyof typeof t] : k.startsWith('on') ? listener : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'm',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    const session = useSessionStore()
    session.setActiveProject('p1')
    session.updateCode('p1', '$a = 1;')
    session.setResult('p1', { ...errorResult(''), status: 'ok' })
  })

  it("sends the drawer's connection with the message when it has one, and nothing otherwise", async () => {
    const ai = useAI()
    await ai.sendMessage('q')
    const calls = send.aiSendMessage.mock.calls as unknown as unknown[][]
    expect(calls[0][3]).toEqual({ projectPath: '/sites/shop' })
    send.aiSendMessage.mockClear()
    useProjectStore().activeProjectId = null as never
    await ai.sendMessage('q')
    expect((send.aiSendMessage.mock.calls as unknown as unknown[][])[0]?.[3]).toBeUndefined()
  })

  it('shows the open table and its FK targets as chips once their descriptions are known, nothing on a SQL tab', async () => {
    const ai = useAI()
    const db = useDatabaseStore()
    const aiStore = useAIStore()
    // the drawer's own project switch (its layout load) settles first, or it resets the tabs under us
    await new Promise((r) => setTimeout(r, 0))
    const tab = db.openSql('select 1')
    db.activateTab(tab.id)
    expect(ai.chips.value.filter((c) => c.attachment.kind === 'table')).toEqual([])
    const tableTab = newTableTab('deployments')
    tableTab.columns = [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }
    ]
    tableTab.foreignKeys = new Map([
      ['site_id', { column: 'site_id', referencedTable: 'sites', referencedColumn: 'id' }]
    ])
    db.tabs.push(tableTab)
    db.activateTab(tableTab.id)
    db.view = 'open'
    expect(ai.schemaTables.value).toEqual(['deployments', 'sites'])
    aiStore.setSchema({
      table: 'deployments',
      columns: tableTab.columns,
      foreignKeys: [...tableTab.foreignKeys.values()],
      rowCount: 1284,
      timestamps: []
    })
    aiStore.setSchema({
      table: 'sites',
      columns: [],
      foreignKeys: [],
      rowCount: 31,
      timestamps: []
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(ai.chips.value.filter((c) => c.attachment.kind === 'table').map((c) => c.label)).toEqual(
      ['deployments · 1,284 rows', 'sites · 31 rows']
    )
    db.view = 'closed'
    expect(ai.chips.value.filter((c) => c.attachment.kind === 'table')).toEqual([])
  })

  it('describes tables one at a time, so the runner is never flooded', async () => {
    const ai = useAI()
    const db = useDatabaseStore()
    await new Promise((r) => setTimeout(r, 0))
    db.tables = [{ name: 'a' }, { name: 'b' }]
    const releases: Array<() => void> = []
    const getColumns = vi.fn(() => new Promise((r) => releases.push(() => r([]))))
    ;(send as Record<string, unknown>).databaseGetColumns = getColumns
    ;(send as Record<string, unknown>).databaseGetForeignKeys = vi.fn(async () => [])
    const both = Promise.all([ai.describeTable('a'), ai.describeTable('b')])
    await new Promise((r) => setTimeout(r, 0))
    expect(getColumns).toHaveBeenCalledTimes(1)
    releases[0]()
    await new Promise((r) => setTimeout(r, 0))
    await new Promise((r) => setTimeout(r, 0))
    expect(getColumns).toHaveBeenCalledTimes(2)
    releases[1]()
    const [a, b] = await both
    expect(a?.table).toBe('a')
    expect(b?.table).toBe('b')
    delete (send as Record<string, unknown>).databaseGetColumns
    delete (send as Record<string, unknown>).databaseGetForeignKeys
  })

  it('drops a description that lands after the drawer moved to another connection, and forgets the old ones', async () => {
    const ai = useAI()
    const db = useDatabaseStore()
    const aiStore = useAIStore()
    await new Promise((r) => setTimeout(r, 0))
    db.setProjectPath('/sites/shop')
    db.tables = [{ name: 'a' }]
    aiStore.setSchema({ table: 'old', columns: [], foreignKeys: [], rowCount: 1, timestamps: [] })
    let release!: (v: unknown) => void
    ;(send as Record<string, unknown>).databaseGetColumns = vi.fn(
      () => new Promise((r) => (release = r))
    )
    ;(send as Record<string, unknown>).databaseGetForeignKeys = vi.fn(async () => [])
    const pending = ai.describeTable('a')
    await new Promise((r) => setTimeout(r, 0))
    db.setProjectPath('/sites/other')
    await new Promise((r) => setTimeout(r, 0))
    expect(aiStore.schema.old).toBeUndefined()
    release([])
    expect(await pending).toBeNull()
    expect(aiStore.schema.a).toBeUndefined()
    delete (send as Record<string, unknown>).databaseGetColumns
    delete (send as Record<string, unknown>).databaseGetForeignKeys
  })

  it('attachTable reads the columns and keys and adds a sticky chip', async () => {
    const ai = useAI()
    const db = useDatabaseStore()
    db.tables = [{ name: 'users', rowCount: 7 }]
    ;(send as Record<string, unknown>).databaseGetColumns = vi.fn(async () => [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }
    ])
    ;(send as Record<string, unknown>).databaseGetForeignKeys = vi.fn(async () => [])
    await ai.attachTable('users')
    const chip = useAIStore().sticky.find((c) => c.id === 'table:users')!
    expect(chip.attachment).toMatchObject({ kind: 'table', table: 'users', rowCount: 7 })
    expect(useAIStore().schema.users.columns).toHaveLength(1)
    delete (send as Record<string, unknown>).databaseGetColumns
    delete (send as Record<string, unknown>).databaseGetForeignKeys
  })

  it('marks a message sent while docked in the drawer with the database scope', async () => {
    const ai = useAI()
    const db = useDatabaseStore()
    await new Promise((r) => setTimeout(r, 0))
    await ai.sendMessage('beside the code')
    db.setAssistantDock('drawer')
    await ai.sendMessage('in the drawer')
    const messages = useAIStore().messages.filter((m) => m.role === 'user')
    expect(messages.map((m) => m.scope)).toEqual([undefined, 'database'])
  })

  it('sends the delta as attachments, then marks it seen so the next message carries nothing', async () => {
    const ai = useAI()
    expect(ai.chips.value.map((c) => c.id)).toEqual(['code', 'runs'])
    await ai.sendMessage('why?')
    const [, messages, projectPath] = send.aiSendMessage.mock.calls[0] as unknown as [
      string,
      { attachments: { kind: string }[] }[],
      string
    ]
    expect(messages[0].attachments.map((a) => a.kind)).toEqual(['code', 'runs'])
    expect(projectPath).toBe('/sites/shop')
    expect(ai.chips.value).toEqual([])
  })

  it('re-reads a sticky file at send and drops a missing one', async () => {
    const ai = useAI()
    send.readFile.mockResolvedValueOnce(read('v1'))
    await ai.attachFile('/sites/shop/app/A.php')
    expect(ai.chips.value.some((c) => c.id === 'file:app/A.php')).toBe(true)
    send.readFile.mockResolvedValueOnce(read('v2'))
    await ai.sendMessage('a')
    const first = send.aiSendMessage.mock.calls[0] as unknown as [
      string,
      { attachments: { kind: string; content?: string }[] }[]
    ]
    expect(first[1][0].attachments.find((a) => a.kind === 'file')?.content).toBe('v2')
    // FileService never throws: a missing or unreadable file comes back as a placeholder with editable: false
    send.readFile.mockResolvedValueOnce(read('[Could not read file]', false))
    await ai.sendMessage('b')
    const second = send.aiSendMessage.mock.calls[1] as unknown as [
      string,
      { attachments: { kind: string }[] }[]
    ]
    expect(second[1][1].attachments.some((a) => a.kind === 'file')).toBe(false)
    expect(ai.chips.value.some((c) => c.id === 'file:app/A.php')).toBe(false)
    expect(useNoticeStore().notices.some((n) => n.message.includes('app/A.php'))).toBe(true)
  })

  it('queues one message while a turn runs and sends it when the turn ends', async () => {
    const ai = useAI()
    const store = useAIStore()
    await ai.sendMessage('first')
    store.startStreaming('m1')
    ai.sendOrQueue('second')
    expect(store.queued).toEqual({ text: 'second' })
    expect(send.aiSendMessage).toHaveBeenCalledTimes(1)
    store.finishStreaming()
    await new Promise((r) => setTimeout(r, 0))
    expect(send.aiSendMessage).toHaveBeenCalledTimes(2)
    expect(store.queued).toBeNull()
  })

  it('keeps the queued message when the turn fails', async () => {
    const ai = useAI()
    const store = useAIStore()
    await ai.sendMessage('first')
    store.startStreaming('m1')
    ai.sendOrQueue('second')
    store.setError({ kind: 'network', message: 'x', provider: 'anthropic' })
    await new Promise((r) => setTimeout(r, 0))
    expect(send.aiSendMessage).toHaveBeenCalledTimes(1)
    expect(store.queued).toBeNull()
    expect(store.restoredText).toBe('second')
  })

  it('marks the delta seen at send, not when the turn ends, so a queued follow-up carries only what is new', async () => {
    // ai:sendMessage resolves when the whole turn is over; the composer must not wait for that
    let endTurn!: () => void
    send.aiSendMessage.mockImplementationOnce(() => new Promise<void>((r) => (endTurn = r)))
    const ai = useAI()
    const store = useAIStore()
    const pending = ai.sendMessage('first')
    await new Promise((r) => setTimeout(r, 0))
    expect(ai.chips.value).toEqual([])
    expect(store.seen.runIds).toHaveLength(1)
    store.startStreaming('m1')
    ai.sendOrQueue('second')
    store.finishStreaming()
    endTurn()
    await pending
    await new Promise((r) => setTimeout(r, 0))
    const second = send.aiSendMessage.mock.calls[1] as unknown as [
      string,
      { attachments: { kind: string }[] }[]
    ]
    expect(second[1][second[1].length - 1].attachments).toEqual([])
  })

  it('undoes the seen marks when the send itself fails', async () => {
    send.aiSendMessage.mockRejectedValueOnce(new Error('ipc down'))
    const ai = useAI()
    await ai.sendMessage('first')
    expect(useAIStore().error?.message).toBe('ipc down')
    expect(ai.chips.value.map((c) => c.id)).toEqual(['code', 'runs'])
  })

  it('does not mark a new conversation seen when a turn of the old one ends after /new', async () => {
    let endTurn!: () => void
    send.aiSendMessage.mockImplementationOnce(() => new Promise<void>((r) => (endTurn = r)))
    const ai = useAI()
    const store = useAIStore()
    const pending = ai.sendMessage('first')
    await new Promise((r) => setTimeout(r, 0))
    ai.newConversation()
    endTurn()
    await pending
    expect(store.seen).toEqual({ codeHash: null, runIds: [] })
    expect(ai.chips.value.map((c) => c.id)).toEqual(['code', 'runs'])
  })

  it('queues a slash action while a turn runs instead of starting a second one', async () => {
    const ai = useAI()
    const store = useAIStore()
    await ai.sendMessage('first')
    store.startStreaming('m1')
    ai.sendOrQueue('What this code does', 'Explain it')
    expect(send.aiSendMessage).toHaveBeenCalledTimes(1)
    expect(store.queued).toEqual({ text: 'What this code does', prompt: 'Explain it' })
    store.finishStreaming()
    await new Promise((r) => setTimeout(r, 0))
    const second = send.aiSendMessage.mock.calls[1] as unknown as [
      string,
      { content: string; prompt?: string }[]
    ]
    expect(second[1][second[1].length - 1]).toMatchObject({
      content: 'What this code does',
      prompt: 'Explain it'
    })
  })

  it('marks an assistant-approved run as seen so it is not re-sent with the next message', async () => {
    const ai = useAI()
    const store = useAIStore()
    await ai.sendMessage('first')
    store.startStreaming('m1')
    store.addToolRequest({
      id: 'run-9',
      conversationId: store.conversationId!,
      kind: 'run',
      toolName: 'execute_tinker',
      input: { code: '1 + 1' },
      canAlwaysAllow: false,
      description: 'Run PHP in Tinker',
      projectPath: '/sites/shop'
    })
    await ai.approveRun('run-9')
    store.finishStreaming()
    expect(ai.chips.value.filter((c) => c.id === 'runs')).toEqual([])
  })

  it('sends a sticky file in full once, then as "unchanged" until it changes', async () => {
    const ai = useAI()
    send.readFile.mockResolvedValue(read('v1'))
    await ai.attachFile('/sites/shop/app/A.php')
    await ai.sendMessage('a')
    await ai.sendMessage('b')
    send.readFile.mockResolvedValue(read('v2'))
    await ai.sendMessage('c')
    const fileOf = (call: number) => {
      const [, messages] = send.aiSendMessage.mock.calls[call] as unknown as [
        string,
        { attachments: { kind: string; content?: string; unchanged?: true }[] }[]
      ]
      return messages[messages.length - 1].attachments.find((x) => x.kind === 'file')
    }
    expect(fileOf(0)).toMatchObject({ content: 'v1' })
    expect(fileOf(1)).toMatchObject({ unchanged: true, content: '' })
    expect(fileOf(2)).toMatchObject({ content: 'v2' })
    expect(fileOf(2)?.unchanged).toBeUndefined()
  })
})

describe('useAI runs from an answer, Edit first, Retry', () => {
  const run = {
    aiSendMessage: vi.fn(async () => {}),
    aiAnswerToolRequest: vi.fn(async () => {}),
    aiResolveToolResult: vi.fn(async () => {}),
    addRunHistory: vi.fn(async (_p: string, e: Record<string, unknown>) => ({
      id: 'h',
      timestamp: 't',
      ...e
    })),
    startSession: vi.fn(async () => 'sess-1'),
    executeCode: vi.fn(async () => ({
      runId: 'run_block',
      source: { kind: 'user' },
      status: 'ok',
      resultMode: 'all',
      blocks: [],
      exception: null,
      parseError: null,
      notices: [],
      sqlQueries: [],
      httpRequests: [],
      stderr: '',
      exitCode: 0,
      executionTime: 5,
      output: ''
    })),
    platform: 'linux'
  }
  const listener = () => () => {}

  beforeEach(() => {
    setActivePinia(createPinia())
    run.aiSendMessage.mockClear()
    run.aiAnswerToolRequest.mockClear()
    window.electronAPI = new Proxy(run, {
      get: (t, k: string) =>
        k in t ? t[k as keyof typeof t] : k.startsWith('on') ? listener : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'sonnet',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    useSessionStore().setActiveProject('p1')
  })

  it('runs code as the assistant and records it under the message, unseen: the model hears of it in the next delta', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.ensureConversation()
    const result = await ai.runCode('1 + 1', 'm1')
    expect(result?.source).toEqual({ kind: 'assistant', code: '1 + 1', model: 'sonnet' })
    expect(store.runsByMessage.m1?.[0]).toMatchObject({ runId: 'run_block', code: '1 + 1' })
    // nobody sent this result to the model, so it must not be marked seen (approveRun's is: see the send pipeline)
    expect(store.seen.runIds).not.toContain('run_block')
    expect(useSessionStore().getSession('p1')?.result?.runId).toBe('run_block')
    expect(run.addRunHistory).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ source: { kind: 'assistant', code: '1 + 1', model: 'sonnet' } })
    )
  })

  it('Edit first puts the code in the editor and tells the model to wait', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.ensureConversation()
    store.isWaiting = true
    store.addToolRequest({ ...runRequest('/sites/shop'), conversationId: store.conversationId! })
    useSessionStore().getOrCreateSession('p1')
    await ai.editFirst('run-1')
    expect(useSessionStore().getSession('p1')?.code).toBe('1 + 1')
    expect(run.aiAnswerToolRequest).toHaveBeenCalledWith('run-1', {
      behavior: 'deny',
      message: EDIT_FIRST_MESSAGE
    })
    expect(store.toolRequests).toHaveLength(0)
  })

  it('Edit first asks before replacing code in the editor, and Cancel leaves everything as it was', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.ensureConversation()
    store.isWaiting = true
    useSessionStore().updateCode('p1', 'echo 1;')
    store.addToolRequest({
      ...runRequest('/sites/shop'),
      id: 'run-2',
      conversationId: store.conversationId!
    })
    const confirm = useConfirm()
    const pending = ai.editFirst('run-2')
    await vi.waitFor(() => expect(confirm.current.value?.title).toBe('Replace the code?'))
    confirm.answer(false)
    await pending
    expect(useSessionStore().getSession('p1')?.code).toBe('echo 1;')
    expect(run.aiAnswerToolRequest).not.toHaveBeenCalled()
    expect(store.toolRequests).toHaveLength(1)
    const again = ai.editFirst('run-2')
    await vi.waitFor(() => expect(confirm.current.value).not.toBeNull())
    confirm.answer(true)
    await again
    expect(useSessionStore().getSession('p1')?.code).toBe('1 + 1')
    expect(store.toolRequests).toHaveLength(0)
  })

  it('retryAnswer removes the last answer and re-sends; it refuses an older answer or a busy turn', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.ensureConversation()
    store.addUserMessage('q1')
    store.startStreaming('a1')
    store.appendStreamContent('x')
    store.finishStreaming()
    store.addUserMessage('q2')
    store.startStreaming('a2')
    store.appendStreamContent('y')
    store.finishStreaming()
    run.aiSendMessage.mockClear()
    await ai.retryAnswer('a1')
    expect(run.aiSendMessage).not.toHaveBeenCalled()
    expect(store.messages).toHaveLength(4)
    await ai.retryAnswer('a2')
    expect(store.messages.map((m) => m.id)).not.toContain('a2')
    expect(store.isWaiting).toBe(true)
    expect(run.aiSendMessage).toHaveBeenCalledTimes(1)
    await ai.retryAnswer('a1')
    expect(run.aiSendMessage).toHaveBeenCalledTimes(1)
  })

  it('shows the editor selection as a chip and sends it with the message', async () => {
    const ai = useAI()
    useSessionStore().updateCode('p1', '$a = 1;\n$b = 2;')
    useUIStore().setSelection({ text: '$b = 2;', from: 2, to: 2 })
    expect(ai.chips.value.map((c) => c.label)).toContain('Selection · line 2')
    await ai.sendMessage('what is this?')
    const sent = run.aiSendMessage.mock.calls[0] as unknown as [
      string,
      { attachments: { kind: string }[] }[]
    ]
    expect(sent[1].at(-1)!.attachments.map((a) => a.kind)).toEqual(['code', 'selection'])
  })

  it('insertCode and replaceCode hand the code to the editor through the ui store', () => {
    const ai = useAI()
    ai.insertCode('User::count();')
    expect(useUIStore().insertRequest).toMatchObject({ code: 'User::count();', mode: 'cursor' })
    ai.replaceCode('User::all();')
    expect(useUIStore().insertRequest).toMatchObject({ code: 'User::all();', mode: 'all' })
  })
})

describe('useAI write cards', () => {
  const w = {
    aiAnswerToolRequest: vi.fn(async () => {}),
    databaseGetColumns: vi.fn(async () => [
      { name: 'id', type: 'int', nullable: false, default: null, isPrimary: true }
    ]),
    databaseGetForeignKeys: vi.fn(async () => []),
    platform: 'linux'
  }
  const request = (sql: string) => ({
    id: 'w1',
    conversationId: 'c1',
    kind: 'write' as const,
    toolName: 'database_write',
    input: { sql },
    canAlwaysAllow: false,
    description: 'Update users',
    projectPath: '/sites/shop',
    write: {
      sql,
      table: 'users',
      kind: 'update' as const,
      affected: 2,
      dryRunMs: 1,
      error: null,
      notDryRun: null,
      production: null,
      stageable: true,
      breakGlass: false
    }
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    w.aiAnswerToolRequest.mockClear()
    window.electronAPI = new Proxy(w, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('stages a write in the grid and tells the model so', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    await new Promise((r) => setTimeout(r, 0))
    db.setProjectPath('/sites/shop')
    const stage = vi.spyOn(db, 'stageWrite').mockResolvedValue(2)
    store.conversationId = 'c1'
    store.isWaiting = true
    store.addToolRequest(request("update users set name = 'z' where id in (1, 2)"))
    await ai.answerWrite('w1', 'stage')
    expect(stage).toHaveBeenCalledWith({
      table: 'users',
      kind: 'update',
      keyColumn: 'id',
      keys: [1, 2],
      set: { name: 'z' }
    })
    expect(w.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'stage' })
    expect(store.toolRequests).toHaveLength(0)
  })

  it('refuses to stage when the keys do not match the rows the dry run changed', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    const stage = vi.spyOn(db, 'stageWrite').mockResolvedValue(1)
    store.conversationId = 'c1'
    store.isWaiting = true
    // the dry run changed 2 rows; the statement names one key
    store.addToolRequest(request("update users set name = 'z' where id = 1"))
    await ai.answerWrite('w1', 'stage')
    expect(stage).not.toHaveBeenCalled()
    expect(w.aiAnswerToolRequest).not.toHaveBeenCalled()
    expect(store.toolRequests).toHaveLength(1)
    expect(useNoticeStore().notices.at(-1)?.message).toContain('cannot be staged')
  })

  it('says so when fewer rows than the dry run changed were staged', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    vi.spyOn(db, 'stageWrite').mockResolvedValue(1)
    store.conversationId = 'c1'
    store.isWaiting = true
    store.addToolRequest(request("update users set name = 'z' where id in (1, 2)"))
    await ai.answerWrite('w1', 'stage')
    expect(w.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'stage' })
    expect(useNoticeStore().notices.at(-1)?.message).toContain('1 of 2 rows')
  })

  it('answers a card once when Stage is pressed twice while it loads', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    const stage = vi.spyOn(db, 'stageWrite').mockResolvedValue(2)
    store.conversationId = 'c1'
    store.isWaiting = true
    store.addToolRequest(request("update users set name = 'z' where id in (1, 2)"))
    await Promise.all([ai.answerWrite('w1', 'stage'), ai.answerWrite('w1', 'commit')])
    expect(stage).toHaveBeenCalledTimes(1)
    expect(w.aiAnswerToolRequest).toHaveBeenCalledTimes(1)
    expect(w.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'stage' })
  })

  it('commits, and reloads the table once the write reports back', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    const reload = vi.spyOn(db, 'reloadTable').mockResolvedValue()
    store.conversationId = 'c1'
    store.isWaiting = true
    store.addToolRequest(request('update users set name = 1 where id = 1'))
    await ai.answerWrite('w1', 'commit')
    expect(w.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'commit' })
    expect(reload).not.toHaveBeenCalled()
    store.applyActivity({
      conversationId: 'c1',
      messageId: 'm',
      toolCallId: 'x',
      toolName: 'mcp__laradebug__database_write',
      phase: 'call'
    })
    store.applyActivity({
      conversationId: 'c1',
      messageId: 'm',
      toolCallId: 'x',
      toolName: 'mcp__laradebug__database_write',
      phase: 'result',
      outcome: 'ok',
      summary: 'changed 1 row (2 ms)'
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(reload).toHaveBeenCalledWith('users')
  })

  it('denies a write like any card', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.conversationId = 'c1'
    store.isWaiting = true
    store.addToolRequest(request('update users set name = 1 where id = 1'))
    await ai.answerWrite('w1', 'deny')
    expect(w.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'deny' })
  })
})

describe('useAI migration cards', () => {
  const path = 'database/migrations/2026_10_05_101500_add_x.php'
  const m = {
    aiAnswerToolRequest: vi.fn(async () => {}),
    migrationWrite: vi.fn(async () => path),
    migrationMigrate: vi.fn(
      async (): Promise<MigrationRunResult> => ({ status: 'migrated', ms: 12, output: '' })
    ),
    migrationPreview: vi.fn(async () => ({
      sql: ['alter table users add x int'],
      output: '',
      ms: 2,
      note: null,
      driver: 'mysql',
      held: null
    })),
    migrationRollback: vi.fn(
      async (): Promise<MigrationRunResult> => ({ status: 'rolledBack', ms: 5, output: '' })
    ),
    platform: 'linux'
  }
  const request = (over: Partial<MigrationRequest> = {}): ToolRequest => ({
    id: 'm1',
    conversationId: 'c1',
    kind: 'migration',
    toolName: 'propose_migration',
    input: {},
    canAlwaysAllow: false,
    description: 'Add x',
    projectPath: '/sites/shop',
    migration: {
      description: 'Add x',
      name: 'add_x',
      source: '<?php // v1',
      previous: null,
      replacesFile: null,
      sql: ['alter table users add x int'],
      previewMs: 3,
      previewNote: null,
      production: null,
      target: 'local',
      driver: 'mysql',
      held: null,
      context: { projectPath: '/sites/shop' },
      breakGlass: false,
      ...over
    }
  })
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(m).forEach(
      (f) => typeof f === 'function' && (f as ReturnType<typeof vi.fn>).mockClear()
    )
    window.electronAPI = new Proxy(m, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    const store = useAIStore()
    store.conversationId = 'c1'
    store.isWaiting = true
  })

  it('Write and migrate writes, runs, answers the model once and reloads the tables the SQL names', async () => {
    const ai = useAI()
    const store = useAIStore()
    const db = useDatabaseStore()
    const reload = vi.spyOn(db, 'reloadTable').mockResolvedValue()
    vi.spyOn(db, 'loadTables').mockResolvedValue()
    store.addToolRequest(request())
    await Promise.all([
      ai.answerMigration('m1', 'writeAndMigrate'),
      ai.answerMigration('m1', 'write')
    ])
    expect(m.migrationWrite).toHaveBeenCalledTimes(1)
    expect(m.migrationWrite).toHaveBeenCalledWith({
      conversationId: 'c1',
      ctx: { projectPath: '/sites/shop' },
      name: 'add_x',
      source: '<?php // v1',
      replaces: null
    })
    expect(m.migrationMigrate).toHaveBeenCalledWith(
      { projectPath: '/sites/shop' },
      path,
      '<?php // v1'
    )
    expect(m.aiAnswerToolRequest).toHaveBeenCalledTimes(1)
    expect(m.aiAnswerToolRequest).toHaveBeenCalledWith('m1', {
      behavior: 'migration',
      answer: { outcome: 'migrated', path, ms: 12 }
    })
    expect(store.migrations.m1).toMatchObject({
      state: 'migrated',
      path,
      busy: false,
      result: 'migrated in 12 ms'
    })
    expect(reload).toHaveBeenCalledWith('users')
  })

  it('Write answers written; a failed write keeps the card pending with the error', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(request())
    m.migrationWrite.mockRejectedValueOnce(new Error('EACCES'))
    await ai.answerMigration('m1', 'write')
    expect(store.migrations.m1).toMatchObject({ state: 'pending', error: 'EACCES', busy: false })
    expect(m.aiAnswerToolRequest).not.toHaveBeenCalled()
    await ai.answerMigration('m1', 'write')
    expect(m.aiAnswerToolRequest).toHaveBeenCalledWith('m1', {
      behavior: 'migration',
      answer: { outcome: 'written', path }
    })
  })

  it('on production ⌘↵ only writes; Deny declines', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(request({ production: ['APP_ENV is production'] }))
    await ai.migrationPrimary('m1')
    expect(m.migrationMigrate).not.toHaveBeenCalled()
    expect(m.aiAnswerToolRequest).toHaveBeenCalledWith('m1', {
      behavior: 'migration',
      answer: { outcome: 'written', path }
    })
    store.addToolRequest({ ...request(), id: 'm2' })
    await ai.answerMigration('m2', 'deny')
    expect(store.migrations.m2.state).toBe('denied')
    expect(m.aiAnswerToolRequest).toHaveBeenLastCalledWith('m2', { behavior: 'deny' })
  })

  it('Migrate later shows a changed file instead of running it, then runs it, and notes it for the next message', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(request())
    await ai.answerMigration('m1', 'write')
    m.migrationMigrate.mockResolvedValueOnce({
      status: 'changed',
      source: '<?php // v2',
      sql: ['alter table users add y int'],
      previewNote: null,
      held: null
    })
    await ai.migrateCard('m1')
    expect(store.migrations.m1).toMatchObject({ state: 'written' })
    expect(store.migrations.m1.request.source).toBe('<?php // v2')
    expect(store.migrations.m1.request.sql).toEqual(['alter table users add y int'])
    expect(store.migrations.m1.result).toMatch(/Migrate again to run it/)
    await ai.migrateCard('m1')
    expect(m.migrationMigrate).toHaveBeenLastCalledWith(
      { projectPath: '/sites/shop' },
      path,
      '<?php // v2'
    )
    expect(store.migrations.m1.state).toBe('migrated')
    expect(store.migrationNotes).toEqual([`${path} migrated`])
    expect(ai.chips.value.find((c) => c.id === 'migrations')?.label).toBe('Migrations · 1')
    await ai.rollbackCard('m1')
    expect(store.migrations.m1).toMatchObject({
      state: 'rolledBack',
      result: 'rolled back in 5 ms'
    })
    expect(store.migrationNotes).toEqual([`${path} migrated`, `${path} rolled back`])
  })

  it('shows a refusal or a failure on the card and keeps the state', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(request())
    await ai.answerMigration('m1', 'write')
    m.migrationMigrate.mockResolvedValueOnce({
      status: 'failed',
      error: 'Duplicate column',
      output: 'SQLSTATE…'
    })
    await ai.migrateCard('m1')
    expect(store.migrations.m1).toMatchObject({
      state: 'written',
      error: 'Duplicate column',
      output: 'SQLSTATE…'
    })
    m.migrationMigrate.mockResolvedValueOnce({
      status: 'refused',
      reason: 'this database counts as production'
    })
    await ai.migrateCard('m1')
    expect(store.migrations.m1.error).toBe('this database counts as production')
  })

  it("runs Migrate and Roll back on the connection the card was proposed for, not the drawer's", async () => {
    const ai = useAI()
    const store = useAIStore()
    const ctx = { projectPath: '/sites/shop', connection: 'mysql2', database: 'shop_copy' }
    store.addToolRequest(request({ context: ctx }))
    await ai.answerMigration('m1', 'writeAndMigrate')
    expect(m.migrationWrite).toHaveBeenCalledWith(expect.objectContaining({ ctx }))
    expect(m.migrationMigrate).toHaveBeenCalledWith(ctx, path, '<?php // v1')
    await ai.rollbackCard('m1')
    expect(m.migrationRollback).toHaveBeenCalledWith(ctx, path)
  })

  it('fails closed when an action is rejected: no card stays busy, and the model is answered', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(request())
    m.migrationMigrate.mockRejectedValueOnce(new Error('Too many requests'))
    await ai.answerMigration('m1', 'writeAndMigrate')
    expect(store.migrations.m1).toMatchObject({
      busy: false,
      error: 'Too many requests',
      state: 'written'
    })
    expect(m.aiAnswerToolRequest).toHaveBeenCalledWith('m1', {
      behavior: 'migration',
      answer: { outcome: 'written', path }
    })
    m.migrationMigrate.mockRejectedValueOnce(new Error('ENOENT'))
    await ai.migrateCard('m1')
    expect(store.migrations.m1).toMatchObject({ busy: false, error: 'ENOENT' })
    store.updateMigration('m1', { state: 'migrated' })
    m.migrationRollback.mockRejectedValueOnce(new Error('Too many requests'))
    await ai.rollbackCard('m1')
    expect(store.migrations.m1).toMatchObject({ busy: false, error: 'Too many requests' })
  })

  it('previews a held proposal on request, and ⌘↵ on a held card is Preview SQL', async () => {
    const ai = useAI()
    const store = useAIStore()
    store.addToolRequest(
      request({ sql: [], held: 'up() does more than Schema calls on literal values' })
    )
    await ai.migrationPrimary('m1')
    expect(m.migrationPreview).toHaveBeenCalledWith({ projectPath: '/sites/shop' }, '<?php // v1')
    expect(m.migrationWrite).not.toHaveBeenCalled()
    expect(store.migrations.m1.request).toMatchObject({
      sql: ['alter table users add x int'],
      held: null
    })
    expect(store.migrations.m1.busy).toBe(false)
    m.migrationPreview.mockRejectedValueOnce(new Error('PHP Parse error'))
    store.updateMigration('m1', { request: { ...store.migrations.m1.request, held: 'x' } })
    await ai.previewMigration('m1')
    expect(store.migrations.m1).toMatchObject({ busy: false, error: 'PHP Parse error' })
  })
})

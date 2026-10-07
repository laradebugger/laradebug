import { defineStore } from 'pinia'
import { notify, useNoticeStore } from './noticeStore'
import { ref, computed, watch, toRaw } from 'vue'
import type {
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  FilterCondition,
  SshSettings,
  PrimaryKeyValue,
  PendingUpdate,
  StagedWrite,
  PendingInsert,
  ForeignKeyInfo,
  AvailableConnection,
  DatabaseLayout,
  DatabaseTabSnapshot,
  ExportRequest
} from '@shared/types'
import { DEFAULT_DATABASE_LAYOUT, isDatabaseLayout } from '@shared/types'
import { useConfirm } from '../composables/useConfirm'
import { useProjectStore } from './projectStore'
import { useSessionStore } from './sessionStore'
import {
  newTableTab,
  newSqlTab,
  newActivityTab,
  sqlColumns,
  editCount,
  type DbTab,
  type TableTab,
  type SqlTab,
  type ActivityTab
} from './database/tabs'
import { loadTableTab, loadPage, commitTab, type DbContext } from './database/tableTab'
import { runSql, explainSql } from './database/sqlTab'

const RECENT_MAX = 5
const SAVE_DELAY = 300

export const useDatabaseStore = defineStore('database', () => {
  // ============ The drawer ============
  const view = ref<DatabaseLayout['view']>('closed')
  const height = ref(DEFAULT_DATABASE_LAYOUT.height)
  const columnWidth = ref(DEFAULT_DATABASE_LAYOUT.columnWidth)
  // Where the assistant column lives (beside the code or docked here), per project
  const assistantDock = ref<'code' | 'drawer'>('code')
  const assistantWidth = ref(380)
  const isOpen = computed(() => view.value !== 'closed')

  // ============ Connection ============
  const connectionInfo = ref<ConnectionInfo | null>(null)
  const projectPath = ref<string | null>(null)
  const sshSettings = ref<SshSettings | null>(null)
  const availableConnections = ref<AvailableConnection[]>([])
  const selectedConnection = ref<AvailableConnection | null>(null)
  const defaultConnectionName = ref<string | null>(null)
  const isLoadingConnections = ref(false)

  // ============ Schema ============
  const tables = ref<TableInfo[]>([])
  const isLoadingTables = ref(false)
  const pinned = ref<string[]>([])
  const recent = ref<string[]>([])

  // ============ Tabs ============
  const tabs = ref<DbTab[]>([])
  const activeTabId = ref<string | null>(null)
  const activeTab = computed<DbTab | null>(
    () => tabs.value.find((t) => t.id === activeTabId.value) ?? null
  )
  const tableTab = computed<TableTab | null>(() =>
    activeTab.value?.kind === 'table' ? activeTab.value : null
  )
  const sqlTab = computed<SqlTab | null>(() =>
    activeTab.value?.kind === 'sql' ? activeTab.value : null
  )
  const activityTab = computed<ActivityTab | null>(() =>
    activeTab.value?.kind === 'activity' ? activeTab.value : null
  )

  // Transient, not per tab
  const jumpedToRowKey = ref<string | null>(null)
  const editingCell = ref<{ rowKey: string; column: string } | null>(null)
  const editingValue = ref<string>('')
  const lastSelectedRowKey = ref<string | null>(null)
  const commitError = ref<string | null>(null)
  const inspectorOpen = ref(false)
  const inspectorRowKey = ref<string | null>(null)

  const error = ref<string | null>(null)
  // The panel's error strip is a notice: set → show under the Database header, clear → dismiss
  watch(error, (message) => {
    if (message) {
      notify({ id: 'database-error', kind: 'error', scope: 'database', message })
    } else {
      useNoticeStore().dismiss('database-error')
    }
  })

  // ============ The façade: the active tab's fields under the names the grid reads ============
  // A table tab's field, or the empty value while no table tab is active
  function tableField<K extends keyof TableTab>(key: K, empty: () => TableTab[K]) {
    return computed<TableTab[K]>({
      get: () => (tableTab.value ? tableTab.value[key] : empty()),
      set: (v) => {
        if (tableTab.value) tableTab.value[key] = v
      }
    })
  }
  // A SQL tab's grid shows its explain while one is set, else its result
  const sqlShown = computed(() => sqlTab.value?.explain ?? sqlTab.value?.result ?? null)
  const sqlResultColumns = computed<ColumnInfo[]>(() =>
    sqlShown.value ? sqlColumns(sqlShown.value) : []
  )
  const selectedTable = computed(() => tableTab.value?.table ?? null)
  const columns = computed<ColumnInfo[]>({
    get: () => tableTab.value?.columns ?? sqlResultColumns.value,
    set: (v) => {
      if (tableTab.value) tableTab.value.columns = v
    }
  })
  const rows = computed<Record<string, unknown>[]>({
    get: () => tableTab.value?.rows ?? sqlShown.value?.rows ?? [],
    set: (v) => {
      if (tableTab.value) tableTab.value.rows = v
    }
  })
  const totalRows = computed(() => tableTab.value?.totalRows ?? sqlShown.value?.total ?? 0)
  const lastSql = computed(() => tableTab.value?.lastSql ?? sqlShown.value?.sql ?? '')
  const lastExecutionTime = computed(() => {
    const tab = activeTab.value
    if (!tab || tab.kind === 'activity') return 0
    return tab.kind === 'sql' ? (tab.explain?.executionTime ?? tab.ms) : tab.ms
  })
  const foreignKeys = tableField('foreignKeys', () => new Map<string, ForeignKeyInfo>())
  const currentPage = tableField('page', () => 1)
  const perPage = tableField('perPage', () => 50)
  const orderBy = tableField('orderBy', () => '')
  const orderDir = tableField('orderDir', () => 'asc' as const)
  const filters = tableField('filters', () => [])
  const showFilters = tableField('showFilters', () => false)
  const pendingUpdates = tableField('pendingUpdates', () => new Map<string, PendingUpdate>())
  const pendingInserts = tableField('pendingInserts', () => new Map<string, PendingInsert>())
  const pendingDeletes = tableField('pendingDeletes', () => new Set<string>())
  const selectedRowKeys = tableField('selectedRowKeys', () => [])
  const isLoadingData = computed(() => tableTab.value?.loading ?? false)
  const isCommitting = computed(() => tableTab.value?.committing ?? false)
  const rawSqlMode = computed(() => sqlTab.value !== null)
  const rawSql = computed({
    get: () => sqlTab.value?.sql ?? '',
    set: (v: string) => {
      if (sqlTab.value) sqlTab.value.sql = v
    }
  })
  const isExecutingQuery = computed(() => sqlTab.value?.running ?? false)

  const totalPages = computed(() => Math.ceil(totalRows.value / perPage.value))
  const hasNextPage = computed(() => currentPage.value < totalPages.value)
  const hasPrevPage = computed(() => currentPage.value > 1)
  const offset = computed(() => (currentPage.value - 1) * perPage.value)
  const isEditable = computed(
    () => tableTab.value !== null && columns.value.some((c) => c.isPrimary)
  )
  const primaryKeyColumns = computed(() =>
    columns.value.filter((c) => c.isPrimary).map((c) => c.name)
  )
  const hasPendingChanges = computed(() =>
    activeTab.value ? editCount(activeTab.value) > 0 : false
  )
  const pendingChangeCount = computed(() => (activeTab.value ? editCount(activeTab.value) : 0))

  const effectiveConnectionName = computed(() => {
    if (selectedConnection.value && selectedConnection.value.name !== defaultConnectionName.value) {
      return selectedConnection.value.connection
    }
    return undefined
  })
  const effectiveDatabaseOverride = computed(() => {
    if (selectedConnection.value && !selectedConnection.value.isLaravelConnection) {
      return selectedConnection.value.database
    }
    return undefined
  })
  /** Strip Vue reactivity for IPC serialization */
  function getSshForIpc(): SshSettings | undefined {
    return sshSettings.value ? JSON.parse(JSON.stringify(sshSettings.value)) : undefined
  }
  const connectionContext = computed<DbContext | null>(() =>
    projectPath.value
      ? {
          projectPath: projectPath.value,
          ssh: getSshForIpc(),
          connection: effectiveConnectionName.value,
          database: effectiveDatabaseOverride.value
        }
      : null
  )

  // ============ Helpers ============
  function getRowKey(row: Record<string, unknown>): string {
    const pkCols = primaryKeyColumns.value
    if (pkCols.length === 0) return ''
    const keyObj: Record<string, unknown> = {}
    for (const col of pkCols) keyObj[col] = row[col]
    return JSON.stringify(keyObj)
  }
  function parsePrimaryKey(rowKey: string): PrimaryKeyValue {
    return JSON.parse(rowKey)
  }
  const describe = (err: unknown, fallback: string): string =>
    err instanceof Error ? err.message : fallback

  // ============ The drawer's view ============
  let lastOpenView: 'open' | 'collapsed' | 'expanded' = 'open'
  function setView(next: DatabaseLayout['view']) {
    view.value = next
    if (next !== 'closed') lastOpenView = next
    scheduleSave()
  }
  function openPanel() {
    setView(lastOpenView)
  }
  function closePanel() {
    setView('closed')
  }
  function togglePanel() {
    if (isOpen.value) closePanel()
    else openPanel()
  }
  function toggleCollapsed() {
    setView(view.value === 'collapsed' ? 'open' : 'collapsed')
  }
  function toggleExpanded() {
    setView(view.value === 'expanded' ? 'open' : 'expanded')
  }
  function setHeight(pct: number) {
    height.value = Math.min(85, Math.max(15, pct))
    scheduleSave()
  }
  function setColumnWidth(px: number) {
    columnWidth.value = Math.min(400, Math.max(180, Math.round(px)))
    scheduleSave()
  }

  // ============ Persistence ============
  let layoutProjectId: string | null = null
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  function snapshot(): DatabaseLayout {
    const tabSnapshots: DatabaseTabSnapshot[] = tabs.value.map((t) =>
      t.kind === 'table'
        ? { kind: 'table', table: t.table }
        : t.kind === 'sql'
          ? { kind: 'sql', sql: t.sql }
          : { kind: 'activity' }
    )
    const active = tabs.value.findIndex((t) => t.id === activeTabId.value)
    return {
      view: view.value,
      height: height.value,
      columnWidth: columnWidth.value,
      pinned: [...pinned.value],
      recent: [...recent.value],
      tabs: tabSnapshots,
      activeTab: active === -1 ? null : active,
      assistantDock: assistantDock.value,
      assistantWidth: assistantWidth.value
    }
  }
  function scheduleSave() {
    if (!layoutProjectId) return
    if (saveTimer) clearTimeout(saveTimer)
    const projectId = layoutProjectId
    saveTimer = setTimeout(() => {
      saveTimer = null
      void window.electronAPI.saveDatabaseLayout(projectId, snapshot())
    }, SAVE_DELAY)
  }
  function applyLayout(layout: DatabaseLayout) {
    view.value = layout.view
    if (layout.view !== 'closed') lastOpenView = layout.view
    height.value = layout.height
    columnWidth.value = layout.columnWidth
    pinned.value = [...layout.pinned]
    recent.value = [...layout.recent]
    assistantDock.value = layout.assistantDock ?? 'code'
    assistantWidth.value = layout.assistantWidth ?? 380
    tabs.value = layout.tabs.map((t) =>
      t.kind === 'table'
        ? newTableTab(t.table)
        : t.kind === 'sql'
          ? newSqlTab(t.sql)
          : newActivityTab()
    )
    activeTabId.value =
      layout.activeTab === null ? null : (tabs.value[layout.activeTab]?.id ?? null)
  }
  /** The drawer of another project: its layout restored, table tabs loading when activated */
  async function switchProject(projectId: string) {
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    layoutProjectId = projectId
    clearTransient()
    let stored: DatabaseLayout | null = null
    try {
      stored = await window.electronAPI.getDatabaseLayout(projectId)
    } catch (err) {
      console.warn('Database layout not read; using the defaults:', err)
    }
    if (layoutProjectId !== projectId) return
    applyLayout(isDatabaseLayout(stored) ? stored : DEFAULT_DATABASE_LAYOUT)
    if (tableTab.value) void ensureLoaded(tableTab.value)
  }

  // ============ Project / connection ============
  function setProjectPath(path: string | null, ssh?: SshSettings | null) {
    const pathChanged = path !== projectPath.value
    const sshChanged = JSON.stringify(ssh ?? null) !== JSON.stringify(sshSettings.value)
    projectPath.value = path
    sshSettings.value = ssh ?? null
    if (pathChanged || sshChanged) {
      tables.value = []
      connectionInfo.value = null
      availableConnections.value = []
      selectedConnection.value = null
      defaultConnectionName.value = null
      error.value = null
      clearTransient()
      // The tabs come back from the layout; their data and edits belong to the old target. A load
      // in flight writes nowhere (its token moved), and the active tab loads again.
      for (const t of tabs.value) {
        if (t.kind === 'table') {
          t.token++
          t.loading = false
          t.loaded = false
          t.columns = []
          t.foreignKeys = new Map()
          t.rows = []
          t.totalRows = 0
          t.pendingUpdates = new Map()
          t.pendingInserts = new Map()
          t.pendingDeletes = new Set()
          t.selectedRowKeys = []
        }
      }
      if (tableTab.value) void ensureLoaded(tableTab.value)
    }
  }

  // C1: the path and the target follow the active project here, panel or no panel, so a tab
  // never loads against the previous project's database
  const projectStore = useProjectStore()
  const sessionStore = useSessionStore()
  watch(
    () => {
      const project = projectStore.activeProject
      const target = sessionStore.activeSession?.executionTarget
      const ssh =
        target && target !== 'local' ? project?.sshConfigs?.find((c) => c.id === target) : null
      return { id: project?.id ?? null, path: project?.path ?? null, ssh: ssh ? toRaw(ssh) : null }
    },
    ({ id, path, ssh }) => {
      setProjectPath(path, ssh)
      if (id && id !== layoutProjectId) void switchProject(id)
    },
    { immediate: true, deep: true }
  )
  function clearTransient() {
    jumpedToRowKey.value = null
    editingCell.value = null
    editingValue.value = ''
    lastSelectedRowKey.value = null
    commitError.value = null
    inspectorOpen.value = false
    inspectorRowKey.value = null
  }

  async function loadConnectionInfo() {
    const ctx = connectionContext.value
    if (!ctx) return
    try {
      connectionInfo.value = await window.electronAPI.databaseGetConnectionInfo(
        ctx.projectPath,
        ctx.ssh,
        ctx.connection,
        ctx.database
      )
    } catch (err) {
      console.error('Failed to load connection info:', err)
      connectionInfo.value = null
    }
  }

  async function loadTables() {
    const ctx = connectionContext.value
    if (!ctx) return
    isLoadingTables.value = true
    error.value = null
    try {
      tables.value = await window.electronAPI.databaseGetTables(
        ctx.projectPath,
        ctx.ssh,
        ctx.connection,
        ctx.database
      )
    } catch (err) {
      error.value = describe(err, 'Failed to load tables')
      tables.value = []
    } finally {
      isLoadingTables.value = false
    }
  }

  async function loadAvailableConnections() {
    if (!projectPath.value) return
    isLoadingConnections.value = true
    try {
      const result = await window.electronAPI.databaseGetAvailableConnections(
        projectPath.value,
        getSshForIpc()
      )
      availableConnections.value = result.connections
      defaultConnectionName.value = result.default
    } catch (err) {
      console.error('Failed to load available connections:', err)
      availableConnections.value = []
    } finally {
      isLoadingConnections.value = false
    }
  }

  /** Another connection is another schema: the table tabs go (asking when one is dirty); SQL tabs stay */
  async function switchConnection(conn: AvailableConnection | null) {
    const edits = tabs.value.reduce((n, t) => n + editCount(t), 0)
    if (edits > 0) {
      const confirmed = await useConfirm().ask({
        title: 'Pending changes',
        message: `Discard ${edits} ${edits === 1 ? 'edit' : 'edits'} and switch the connection?`,
        confirmLabel: 'Discard and switch',
        destructive: true
      })
      if (!confirmed) return
    }
    selectedConnection.value = conn
    tabs.value = tabs.value.filter((t) => t.kind === 'sql')
    if (!tabs.value.some((t) => t.id === activeTabId.value))
      activeTabId.value = tabs.value[0]?.id ?? null
    clearTransient()
    scheduleSave()
    await loadConnectionInfo()
    await loadTables()
  }

  // ============ Tabs ============
  function touchRecent(table: string) {
    recent.value = [table, ...recent.value.filter((t) => t !== table)].slice(0, RECENT_MAX)
  }
  function togglePin(table: string) {
    pinned.value = pinned.value.includes(table)
      ? pinned.value.filter((t) => t !== table)
      : [...pinned.value, table]
    scheduleSave()
  }

  /** Loads a table tab that has nothing yet; a failure stays on the tab as empty rows and a notice */
  async function ensureLoaded(tab: TableTab) {
    if (tab.loaded || tab.loading) return
    await loadTab(tab)
  }
  /** Loads the tab (meta when missing, then the page); the notice's Retry loads again */
  async function loadTab(tab: TableTab) {
    const ctx = connectionContext.value
    if (!ctx) return
    try {
      await loadTableTab(ctx, tab)
    } catch (err) {
      if (tabs.value.includes(tab)) {
        notify({
          kind: 'error',
          scope: 'database',
          message: `${tab.table}: ${describe(err, 'could not load')}`,
          action: { label: 'Retry', run: () => void loadTab(tab) }
        })
      }
    }
  }
  function waitFor(tab: TableTab): Promise<void> {
    return new Promise((resolve) => {
      const started = Date.now()
      const tick = () =>
        !tab.loading || Date.now() - started > 10_000 ? resolve() : setTimeout(tick, 50)
      tick()
    })
  }

  /**
   * A write the model proposed, put in the grid as pending edits: the table's tab shows only the
   * named rows, each change sits over the loaded value, and Commit / Discard work as for hand edits.
   */
  /**
   * Puts a write the assistant proposed into the grid as pending edits. Each key is matched to a
   * loaded row and keyed by that row's own value ('5' in the SQL is row 5); a key not on the page
   * is not staged. Returns how many rows were staged
   */
  async function stageWrite(staged: StagedWrite): Promise<number> {
    if (!isOpen.value) openPanel()
    await openTable(staged.table)
    const tab = findTableTab(staged.table)
    if (!tab) return 0
    tab.filters =
      staged.keys.length === 1
        ? [{ column: staged.keyColumn, operator: '=', value: String(staged.keys[0]) }]
        : [{ column: staged.keyColumn, operator: 'in', value: staged.keys.join(',') }]
    tab.showFilters = true
    tab.page = 1
    const ctx = connectionContext.value
    if (ctx) await loadPage(ctx, tab)
    let count = 0
    for (const key of staged.keys) {
      const row = tab.rows.find((r) => String(r[staged.keyColumn]) === String(key))
      if (!row) continue
      count++
      const primaryKey = { [staged.keyColumn]: row[staged.keyColumn] }
      const rowKey = JSON.stringify(primaryKey)
      if (staged.kind === 'delete') {
        tab.pendingDeletes.add(rowKey)
        continue
      }
      const existing = tab.pendingUpdates.get(rowKey)
      const edits = { ...(existing?.edits ?? {}) }
      for (const [column, value] of Object.entries(staged.set)) {
        edits[column] = {
          column,
          originalValue: row[column],
          newValue: value,
          isNull: value === null
        }
      }
      tab.pendingUpdates.set(rowKey, { type: 'update', primaryKey, edits } as PendingUpdate)
    }
    return count
  }

  /** After a committed write: every tab of that table loads its page again; pending edits stay */
  async function reloadTable(table: string): Promise<void> {
    const ctx = connectionContext.value
    if (!ctx) return
    for (const tab of tabs.value) {
      if (tab.kind === 'table' && tab.table === table && tab.loaded) await loadPage(ctx, tab)
    }
  }

  function setAssistantDock(dock: 'code' | 'drawer') {
    assistantDock.value = dock
    scheduleSave()
  }
  function setAssistantWidth(px: number) {
    assistantWidth.value = Math.min(600, Math.max(280, Math.round(px)))
    scheduleSave()
  }

  function findTableTab(table: string): TableTab | undefined {
    return tabs.value.find((t): t is TableTab => t.kind === 'table' && t.table === table)
  }

  function activateTab(id: string) {
    if (activeTabId.value === id) return
    editingCell.value = null
    editingValue.value = ''
    lastSelectedRowKey.value = null
    activeTabId.value = id
    const tab = activeTab.value
    if (tab?.kind === 'table') {
      touchRecent(tab.table)
      void ensureLoaded(tab)
    }
    scheduleSave()
  }

  async function openTable(table: string) {
    const existing = findTableTab(table)
    if (existing) {
      activateTab(existing.id)
      touchRecent(table)
      return
    }
    tabs.value.push(newTableTab(table))
    const live = findTableTab(table)! // the reactive proxy, not the plain object pushed
    activeTabId.value = live.id
    touchRecent(table)
    scheduleSave()
    await ensureLoaded(live)
  }

  function openSql(sql = ''): SqlTab {
    const tab = newSqlTab(sql)
    tabs.value.push(tab)
    activateTab(tab.id)
    scheduleSave()
    return tabs.value[tabs.value.length - 1] as SqlTab
  }

  /** The one Activity tab: activated when open, opened otherwise */
  function openActivity(): ActivityTab {
    const existing = tabs.value.find((t): t is ActivityTab => t.kind === 'activity')
    if (existing) {
      activateTab(existing.id)
      return existing
    }
    tabs.value.push(newActivityTab())
    const live = tabs.value[tabs.value.length - 1] as ActivityTab
    activateTab(live.id)
    scheduleSave()
    return live
  }

  /** Closes a tab; a dirty one asks first. Resolves true when it closed. */
  async function closeTab(id: string): Promise<boolean> {
    const index = tabs.value.findIndex((t) => t.id === id)
    if (index === -1) return false
    const tab = tabs.value[index]
    const edits = editCount(tab)
    if (edits > 0) {
      const confirmed = await useConfirm().ask({
        title: 'Pending changes',
        message: `Discard ${edits} ${edits === 1 ? 'edit' : 'edits'} to ${tab.kind === 'table' ? tab.table : 'this tab'}?`,
        confirmLabel: 'Discard',
        destructive: true
      })
      if (!confirmed) return false
    }
    if (tab.kind === 'table') tab.token++ // a load in flight writes nowhere
    tabs.value.splice(index, 1)
    if (activeTabId.value === id) {
      const next = tabs.value[index] ?? tabs.value[index - 1] ?? null
      activeTabId.value = null
      if (next) activateTab(next.id)
      else clearTransient()
    }
    scheduleSave()
    return true
  }

  async function closeOtherTabs(id: string) {
    for (const other of [...tabs.value]) {
      if (other.id !== id) await closeTab(other.id)
    }
  }

  // ============ Paging, sorting, filtering (the active table tab) ============
  function reloadActive(): Promise<void> {
    const ctx = connectionContext.value
    const tab = tableTab.value
    if (!ctx || !tab) return Promise.resolve()
    error.value = null
    return loadPage(ctx, tab).catch((err) => {
      error.value = describe(err, 'Failed to load data')
    })
  }
  function setSort(column: string) {
    const tab = tableTab.value
    if (!tab) return
    if (tab.orderBy === column) tab.orderDir = tab.orderDir === 'asc' ? 'desc' : 'asc'
    else {
      tab.orderBy = column
      tab.orderDir = 'asc'
    }
    tab.page = 1
    void reloadActive()
  }
  function setPage(page: number) {
    const tab = tableTab.value
    if (!tab || page < 1 || page > totalPages.value) return
    tab.page = page
    void reloadActive()
  }
  function nextPage() {
    if (hasNextPage.value) setPage(currentPage.value + 1)
  }
  function prevPage() {
    if (hasPrevPage.value) setPage(currentPage.value - 1)
  }
  function setOffset(newOffset: number) {
    const tab = tableTab.value
    if (!tab) return
    const valid = Math.max(0, Math.min(newOffset, Math.max(0, tab.totalRows - 1)))
    tab.page = Math.floor(valid / tab.perPage) + 1
    void reloadActive()
  }
  function setLimit(newLimit: number) {
    const tab = tableTab.value
    if (!tab) return
    const valid = Math.max(1, Math.min(newLimit, 1000))
    const currentOffset = (tab.page - 1) * tab.perPage
    tab.perPage = valid
    tab.page = Math.floor(currentOffset / valid) + 1
    void reloadActive()
  }
  function addFilter(filter: FilterCondition) {
    tableTab.value?.filters.push(filter)
  }
  function removeFilter(index: number) {
    tableTab.value?.filters.splice(index, 1)
  }
  function clearFilters() {
    const tab = tableTab.value
    if (!tab) return
    tab.filters = []
    tab.page = 1
    void reloadActive()
  }
  function applyFilters(): Promise<void> {
    const tab = tableTab.value
    if (!tab) return Promise.resolve()
    tab.page = 1
    return reloadActive()
  }
  function toggleFilters() {
    const tab = tableTab.value
    if (tab) tab.showFilters = !tab.showFilters
  }

  // ============ SQL ============
  function setRawSql(sql: string) {
    if (!sqlTab.value || sqlTab.value.sql === sql) return
    sqlTab.value.sql = sql
    sqlTab.value.explain = null
    scheduleSave()
  }
  async function explainActive() {
    const ctx = connectionContext.value
    const tab = sqlTab.value
    if (!ctx || !tab) return
    error.value = null
    try {
      await explainSql(ctx, tab)
    } catch (err) {
      error.value = describe(err, 'Explain failed')
    }
  }
  function clearExplain() {
    if (sqlTab.value) sqlTab.value.explain = null
  }
  async function executeRawSql() {
    const ctx = connectionContext.value
    const tab = sqlTab.value
    if (!ctx || !tab) return
    error.value = null
    try {
      await runSql(ctx, tab)
    } catch (err) {
      error.value = describe(err, 'Query execution failed')
    }
  }

  // ============ Export ============
  const exporting = ref(false)
  /** Every matching row of the active table (its filters and sort), or the SQL tab's rows, to a CSV file */
  async function exportCsv() {
    const ctx = connectionContext.value
    const tab = activeTab.value
    if (!ctx || !tab || tab.kind === 'activity' || exporting.value) return
    // A SQL tab exports the rows it shows: the editor's text is never run again for an export
    const shown = tab.kind === 'sql' ? (tab.explain ?? tab.result) : null
    if (tab.kind === 'sql' && !shown) return
    const request: ExportRequest =
      tab.kind === 'table'
        ? {
            table: tab.table,
            filters: JSON.parse(JSON.stringify(tab.filters)),
            orderBy: tab.orderBy,
            orderDir: tab.orderDir
          }
        : { columns: [...shown!.columns], rows: JSON.parse(JSON.stringify(shown!.rows)) }
    exporting.value = true
    try {
      const result = await window.electronAPI.databaseExportCsv(
        ctx.projectPath,
        request,
        ctx.ssh,
        ctx.connection,
        ctx.database
      )
      if (!result.path) return // the dialog was cancelled
      const file = result.path.split('/').pop() ?? result.path
      notify({
        kind: 'success',
        scope: 'database',
        message: result.capped
          ? `Exported the first ${result.rows.toLocaleString('en-US')} rows to ${file}`
          : `Exported ${result.rows.toLocaleString('en-US')} rows to ${file}`
      })
    } catch (err) {
      notify({
        kind: 'error',
        scope: 'database',
        message: `Export failed: ${describe(err, 'unknown error')}`
      })
    } finally {
      exporting.value = false
    }
  }

  async function refresh() {
    if (sqlTab.value) await executeRawSql()
    else if (tableTab.value) await reloadActive()
    else await loadTables()
  }

  // ============ Navigation ============
  function navigateToRecord(tableName: string, recordId: number | string, targetColumn = 'id') {
    let tab = findTableTab(tableName)
    if (!tab) {
      tabs.value.push(newTableTab(tableName))
      tab = findTableTab(tableName)!
    }
    tab.filters = [{ column: targetColumn, operator: '=', value: String(recordId) }]
    tab.showFilters = true
    tab.page = 1
    if (activeTabId.value !== tab.id) {
      activeTabId.value = null // activateTab must not short-circuit on an unchanged id
      activateTab(tab.id)
    }
    const ctx = connectionContext.value
    if (!ctx) return
    error.value = null
    const target = tab
    // With the columns known a page load in flight is superseded by the filtered one (its token
    // moves); a meta load in flight is waited for, then the filtered page is asked for
    const load =
      target.columns.length > 0
        ? loadPage(ctx, target)
        : target.loading
          ? waitFor(target).then(() => loadPage(ctx, target))
          : loadTableTab(ctx, target)
    void load
      .then(() => {
        if (target.rows.length > 0 && tableTab.value === target) {
          jumpedToRowKey.value = getRowKey(target.rows[0])
          setTimeout(() => (jumpedToRowKey.value = null), 3000)
        }
      })
      .catch((err) => (error.value = describe(err, 'Failed to load data')))
  }
  function navigateToForeignKey(columnName: string, value: unknown) {
    if (value === null || value === undefined) return
    const fk = foreignKeys.value.get(columnName)
    if (!fk) return
    navigateToRecord(fk.referencedTable, value as string | number, fk.referencedColumn)
  }

  // ============ Selection Actions ============

  function selectRow(
    rowKey: string,
    event: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }
  ) {
    const isMultiSelect = event.metaKey || event.ctrlKey
    const isRangeSelect = event.shiftKey

    if (isRangeSelect && lastSelectedRowKey.value) {
      const allKeys = rows.value.map((r) => getRowKey(r))
      const startIdx = allKeys.indexOf(lastSelectedRowKey.value)
      const endIdx = allKeys.indexOf(rowKey)
      if (startIdx !== -1 && endIdx !== -1) {
        const [from, to] = [Math.min(startIdx, endIdx), Math.max(startIdx, endIdx)]
        const rangeKeys = allKeys.slice(from, to + 1)
        if (isMultiSelect) {
          const newSet = new Set([...selectedRowKeys.value, ...rangeKeys])
          selectedRowKeys.value = [...newSet]
        } else {
          selectedRowKeys.value = rangeKeys
        }
      }
    } else if (isMultiSelect) {
      const idx = selectedRowKeys.value.indexOf(rowKey)
      if (idx !== -1) {
        selectedRowKeys.value.splice(idx, 1)
      } else {
        selectedRowKeys.value.push(rowKey)
      }
    } else {
      selectedRowKeys.value = [rowKey]
    }
    lastSelectedRowKey.value = rowKey
  }

  function clearSelection() {
    selectedRowKeys.value = []
    lastSelectedRowKey.value = null
  }

  function selectAll() {
    selectedRowKeys.value = rows.value.map((r) => getRowKey(r))
  }

  // ============ Cell Editing Actions ============

  function getCellDisplayValue(rowKey: string, column: string): unknown {
    // Check pending updates first
    const pendingUpdate = pendingUpdates.value.get(rowKey)
    if (pendingUpdate?.edits[column]) {
      const edit = pendingUpdate.edits[column]
      return edit.isNull ? null : edit.newValue
    }
    // Check pending inserts
    const pendingInsert = pendingInserts.value.get(rowKey)
    if (pendingInsert) {
      return pendingInsert.values[column] ?? null
    }
    // Fall back to original row data
    const row = rows.value.find((r) => getRowKey(r) === rowKey)
    return row ? row[column] : null
  }

  function startEditing(rowKey: string, column: string) {
    // A row marked for deletion is not edited; unmark it first
    if (!isEditable.value || pendingDeletes.value.has(rowKey)) return
    const currentValue = getCellDisplayValue(rowKey, column)
    editingCell.value = { rowKey, column }
    editingValue.value = currentValue === null ? '' : String(currentValue)
  }

  function confirmEdit() {
    if (!editingCell.value) return
    const { rowKey, column } = editingCell.value

    // Handle pending insert rows
    const pendingInsert = pendingInserts.value.get(rowKey)
    if (pendingInsert) {
      pendingInsert.values[column] = editingValue.value
      editingCell.value = null
      return
    }

    // For existing rows
    const row = rows.value.find((r) => getRowKey(r) === rowKey)
    if (!row) {
      editingCell.value = null
      return
    }

    const originalValue = row[column]
    const newValue = editingValue.value

    // No change? Remove the edit for this cell
    if (String(originalValue ?? '') === newValue) {
      const existing = pendingUpdates.value.get(rowKey)
      if (existing) {
        delete existing.edits[column]
        if (Object.keys(existing.edits).length === 0) {
          pendingUpdates.value.delete(rowKey)
        }
      }
      editingCell.value = null
      return
    }

    // Record the edit
    let update = pendingUpdates.value.get(rowKey)
    if (!update) {
      update = {
        type: 'update',
        primaryKey: parsePrimaryKey(rowKey),
        edits: {}
      }
      pendingUpdates.value.set(rowKey, update)
    }
    update.edits[column] = {
      column,
      originalValue,
      newValue,
      isNull: false
    }

    editingCell.value = null
  }

  function cancelEdit() {
    editingCell.value = null
    editingValue.value = ''
  }

  function setCellNull(rowKey: string, column: string) {
    // Handle pending insert rows
    const pendingInsert = pendingInserts.value.get(rowKey)
    if (pendingInsert) {
      pendingInsert.values[column] = pendingInsert.values[column] === null ? '' : null
      return
    }

    const row = rows.value.find((r) => getRowKey(r) === rowKey)
    if (!row) return

    let update = pendingUpdates.value.get(rowKey)
    const currentEdit = update?.edits[column]
    const currentIsNull = currentEdit ? currentEdit.isNull : row[column] === null

    if (!update) {
      update = { type: 'update', primaryKey: parsePrimaryKey(rowKey), edits: {} }
      pendingUpdates.value.set(rowKey, update)
    }

    if (currentIsNull) {
      update.edits[column] = {
        column,
        originalValue: row[column],
        newValue: '',
        isNull: false
      }
    } else {
      update.edits[column] = {
        column,
        originalValue: row[column],
        newValue: null,
        isNull: true
      }
    }
  }

  // ============ Row Operations ============

  function markForDeletion(rowKeys?: string[]) {
    const keys = rowKeys || [...selectedRowKeys.value]
    for (const key of keys) {
      // If this is a pending insert row, just remove it entirely
      if (pendingInserts.value.has(key)) {
        const newMap = new Map(pendingInserts.value)
        newMap.delete(key)
        pendingInserts.value = newMap
        // Remove from selection
        const idx = selectedRowKeys.value.indexOf(key)
        if (idx !== -1) selectedRowKeys.value.splice(idx, 1)
        continue
      }
      // For existing rows, toggle delete status
      if (pendingDeletes.value.has(key)) {
        pendingDeletes.value.delete(key)
      } else {
        pendingDeletes.value.add(key)
      }
    }
    // Force reactivity update
    pendingDeletes.value = new Set(pendingDeletes.value)
  }

  function insertNewRow() {
    if (!isEditable.value) return
    const tempId = crypto.randomUUID()
    const values: Record<string, unknown> = {}
    for (const col of columns.value) {
      // Auto-increment PK columns default to null
      if (col.isPrimary) {
        values[col.name] = null
      } else {
        values[col.name] = col.default ?? (col.nullable ? null : '')
      }
    }
    const newMap = new Map(pendingInserts.value)
    newMap.set(tempId, {
      type: 'insert',
      tempId,
      values
    })
    pendingInserts.value = newMap
  }

  function duplicateRow(rowKey: string) {
    if (!isEditable.value) return
    const sourceRow = rows.value.find((r) => getRowKey(r) === rowKey)
    if (!sourceRow) return

    const tempId = crypto.randomUUID()
    const values: Record<string, unknown> = { ...sourceRow }
    // Clear PK columns so DB auto-generates them
    for (const pkCol of primaryKeyColumns.value) {
      values[pkCol] = null
    }
    const newMap = new Map(pendingInserts.value)
    newMap.set(tempId, {
      type: 'insert',
      tempId,
      values
    })
    pendingInserts.value = newMap
  }

  function removeInsert(tempId: string) {
    const newMap = new Map(pendingInserts.value)
    newMap.delete(tempId)
    pendingInserts.value = newMap
  }

  // ============ Commit / Discard ============

  // ============ Row Inspector ============

  function openInspector(rowKey: string) {
    inspectorRowKey.value = rowKey
    inspectorOpen.value = true
  }

  function closeInspector() {
    inspectorOpen.value = false
    inspectorRowKey.value = null
  }

  function stepInspector(delta: -1 | 1) {
    if (!inspectorRowKey.value) return
    const allKeys = rows.value.map((r) => getRowKey(r))
    const idx = allKeys.indexOf(inspectorRowKey.value)
    if (idx === -1) return
    const nextIdx = idx + delta
    if (nextIdx < 0 || nextIdx >= allKeys.length) return
    inspectorRowKey.value = allKeys[nextIdx]
  }

  function notifyCommitFailed(message: string, tab: TableTab) {
    notify({
      kind: 'error',
      scope: 'database',
      message: `Commit failed: ${message}`,
      action: { label: 'Retry', run: () => commitChanges(tab) }
    })
  }

  // ============ Commit / Discard ============

  function discardAllChanges() {
    const tab = tableTab.value
    if (!tab) return
    tab.pendingUpdates = new Map()
    tab.pendingInserts = new Map()
    tab.pendingDeletes = new Set()
    editingCell.value = null
    commitError.value = null
  }

  /** Commits a tab's pending edits — the active one, or the one a Retry was issued for */
  async function commitChanges(target: TableTab | null = tableTab.value) {
    const ctx = connectionContext.value
    const tab = target
    if (!ctx || !tab || !tabs.value.includes(tab) || editCount(tab) === 0) return
    commitError.value = null
    const outcome = await commitTab(ctx, tab)
    if (!outcome.ok) {
      commitError.value = outcome.message
      notifyCommitFailed(outcome.message, tab)
      return
    }
    if (tableTab.value === tab) clearSelection()
    const committed = `${outcome.count} change${outcome.count === 1 ? '' : 's'} committed`
    if (outcome.reloadFailed) {
      // One notice per scope: the reload failure rides with the commit, never as a failed commit
      notify({
        kind: 'error',
        scope: 'database',
        message: `${committed}, but ${tab.table} could not be reloaded: ${outcome.reloadFailed}`,
        action: { label: 'Reload', run: () => void loadTab(tab) }
      })
      return
    }
    notify({ kind: 'success', scope: 'database', message: committed })
  }

  return {
    // The drawer
    view,
    height,
    columnWidth,
    assistantDock,
    assistantWidth,
    setAssistantDock,
    setAssistantWidth,
    isOpen,
    setView,
    openPanel,
    closePanel,
    togglePanel,
    toggleCollapsed,
    toggleExpanded,
    setHeight,
    setColumnWidth,
    switchProject,

    // Connection
    connectionInfo,
    projectPath,
    setProjectPath,
    loadConnectionInfo,
    availableConnections,
    selectedConnection,
    defaultConnectionName,
    isLoadingConnections,
    loadAvailableConnections,
    switchConnection,
    connectionContext,

    // Schema
    tables,
    isLoadingTables,
    loadTables,
    pinned,
    recent,
    togglePin,

    // Tabs
    tabs,
    activeTabId,
    activeTab,
    tableTab,
    sqlTab,
    activityTab,
    openTable,
    stageWrite,
    reloadTable,
    openSql,
    openActivity,
    activateTab,
    closeTab,
    closeOtherTabs,

    // The active tab (façade)
    selectedTable,
    columns,
    foreignKeys,
    jumpedToRowKey,
    rows,
    totalRows,
    currentPage,
    perPage,
    orderBy,
    orderDir,
    filters,
    showFilters,
    rawSqlMode,
    rawSql,
    isLoadingData,
    isExecutingQuery,
    error,
    lastSql,
    lastExecutionTime,
    totalPages,
    hasNextPage,
    hasPrevPage,
    offset,
    isEditable,
    primaryKeyColumns,
    hasPendingChanges,
    pendingChangeCount,
    setSort,
    setPage,
    nextPage,
    prevPage,
    setOffset,
    setLimit,
    addFilter,
    removeFilter,
    clearFilters,
    applyFilters,
    toggleFilters,
    setRawSql,
    executeRawSql,
    explainActive,
    clearExplain,
    exporting,
    exportCsv,
    refresh,
    navigateToRecord,
    navigateToForeignKey,

    // Editing
    selectedRowKeys,
    editingCell,
    editingValue,
    pendingUpdates,
    pendingInserts,
    pendingDeletes,
    isCommitting,
    commitError,
    getRowKey,
    selectRow,
    clearSelection,
    selectAll,
    getCellDisplayValue,
    startEditing,
    confirmEdit,
    cancelEdit,
    setCellNull,
    markForDeletion,
    insertNewRow,
    duplicateRow,
    removeInsert,
    discardAllChanges,
    commitChanges,

    // Row inspector
    inspectorOpen,
    inspectorRowKey,
    openInspector,
    closeInspector,
    stepInspector
  }
})

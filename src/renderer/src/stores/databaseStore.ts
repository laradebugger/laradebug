import { defineStore } from 'pinia'
import { notify, useNoticeStore } from './noticeStore'
import { ref, computed, watch } from 'vue'
import type {
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  FilterCondition,
  ActivityTimelineEntry,
  SshSettings,
  PrimaryKeyValue,
  CellEdit,
  PendingUpdate,
  PendingInsert,
  DatabaseCommitPayload,
  ForeignKeyInfo,
  AvailableConnection
} from '@shared/types'

export const useDatabaseStore = defineStore('database', () => {
  // Panel state
  const isOpen = ref(false)

  // Connection
  const connectionInfo = ref<ConnectionInfo | null>(null)

  // Schema
  const tables = ref<TableInfo[]>([])
  const selectedTable = ref<string | null>(null)
  const columns = ref<ColumnInfo[]>([])
  const foreignKeys = ref<Map<string, ForeignKeyInfo>>(new Map())

  // Navigation highlight
  const jumpedToRowKey = ref<string | null>(null)

  // Data
  const rows = ref<Record<string, unknown>[]>([])
  const totalRows = ref(0)
  const currentPage = ref(1)
  const perPage = ref(25)
  const orderBy = ref('')
  const orderDir = ref<'asc' | 'desc'>('asc')
  const lastSql = ref('')
  const lastExecutionTime = ref(0)

  // Filters
  const filters = ref<FilterCondition[]>([])
  const showFilters = ref(false)

  // Raw SQL mode
  const rawSqlMode = ref(false)
  const rawSql = ref('')

  // Loading states
  const isLoadingTables = ref(false)
  const isLoadingData = ref(false)
  const isExecutingQuery = ref(false)

  // Error
  const error = ref<string | null>(null)
  // The panel's error strip is a notice now: set → show under the Database header, clear → dismiss
  watch(error, (message) => {
    if (message) {
      notify({ id: 'database-error', kind: 'error', scope: 'database', message })
    } else {
      useNoticeStore().dismiss('database-error')
    }
  })

  // Project path (needed for API calls)
  const projectPath = ref<string | null>(null)

  // SSH settings (when execution target is remote)
  const sshSettings = ref<SshSettings | null>(null)

  // Connection switcher state
  const availableConnections = ref<AvailableConnection[]>([])
  const selectedConnection = ref<AvailableConnection | null>(null)
  const defaultConnectionName = ref<string | null>(null)
  const isLoadingConnections = ref(false)

  // Activity Timeline state
  const activityEntries = ref<ActivityTimelineEntry[]>([])
  const activityTimeRange = ref<number>(1)
  const activityTimeUnit = ref<'minutes' | 'hours' | 'days'>('hours')
  const activityAutoRefresh = ref(false)
  const isLoadingActivity = ref(false)
  const activityError = ref<string | null>(null)

  // ============ Editing State ============

  // Selection
  const selectedRowKeys = ref<string[]>([])
  const lastSelectedRowKey = ref<string | null>(null)

  // Active cell editing
  const editingCell = ref<{ rowKey: string; column: string } | null>(null)
  const editingValue = ref<string>('')

  // Pending changes
  const pendingUpdates = ref<Map<string, PendingUpdate>>(new Map())
  const pendingInserts = ref<Map<string, PendingInsert>>(new Map())
  const pendingDeletes = ref<Set<string>>(new Set())

  // Commit state
  const isCommitting = ref(false)
  const commitError = ref<string | null>(null)

  // Row inspector modal state
  const inspectorOpen = ref(false)
  const inspectorRowKey = ref<string | null>(null)

  // ============ Computed ============

  // Convert time range to hours for API
  const activityHoursBack = computed(() => {
    switch (activityTimeUnit.value) {
      case 'minutes':
        return activityTimeRange.value / 60
      case 'days':
        return activityTimeRange.value * 24
      default:
        return activityTimeRange.value
    }
  })

  const totalPages = computed(() => Math.ceil(totalRows.value / perPage.value))
  const hasNextPage = computed(() => currentPage.value < totalPages.value)
  const hasPrevPage = computed(() => currentPage.value > 1)
  const offset = computed(() => (currentPage.value - 1) * perPage.value)

  // Editing computed
  const isEditable = computed(() => columns.value.some((c) => c.isPrimary))

  const primaryKeyColumns = computed(() => columns.value.filter((c) => c.isPrimary).map((c) => c.name))

  const hasPendingChanges = computed(
    () =>
      pendingUpdates.value.size > 0 || pendingInserts.value.size > 0 || pendingDeletes.value.size > 0
  )

  const pendingChangeCount = computed(
    () => pendingUpdates.value.size + pendingInserts.value.size + pendingDeletes.value.size
  )

  // Connection switcher computed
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

  // ============ Helpers ============

  function getRowKey(row: Record<string, unknown>): string {
    const pkCols = primaryKeyColumns.value
    if (pkCols.length === 0) return ''
    const keyObj: Record<string, unknown> = {}
    for (const col of pkCols) {
      keyObj[col] = row[col]
    }
    return JSON.stringify(keyObj)
  }

  function parsePrimaryKey(rowKey: string): PrimaryKeyValue {
    return JSON.parse(rowKey)
  }

  // ============ Actions ============

  function openPanel() {
    isOpen.value = true
  }

  function closePanel() {
    isOpen.value = false
  }

  function togglePanel() {
    isOpen.value = !isOpen.value
  }

  function setProjectPath(path: string | null, ssh?: SshSettings | null) {
    const pathChanged = path !== projectPath.value
    const sshChanged = JSON.stringify(ssh ?? null) !== JSON.stringify(sshSettings.value)
    projectPath.value = path
    sshSettings.value = ssh ?? null
    if (pathChanged || sshChanged) {
      reset()
    }
  }

  /** Strip Vue reactivity for IPC serialization */
  function getSshForIpc(): SshSettings | undefined {
    return sshSettings.value ? JSON.parse(JSON.stringify(sshSettings.value)) : undefined
  }

  async function loadConnectionInfo() {
    if (!projectPath.value) return

    try {
      connectionInfo.value = await window.electronAPI.databaseGetConnectionInfo(
        projectPath.value,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )
    } catch (err) {
      console.error('Failed to load connection info:', err)
      connectionInfo.value = null
    }
  }

  async function loadTables() {
    if (!projectPath.value) return

    isLoadingTables.value = true
    error.value = null

    try {
      tables.value = await window.electronAPI.databaseGetTables(projectPath.value, getSshForIpc(), effectiveConnectionName.value, effectiveDatabaseOverride.value)
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load tables'
      tables.value = []
    } finally {
      isLoadingTables.value = false
    }
  }

  async function selectTable(tableName: string) {
    if (!projectPath.value) return

    // Discard pending changes when switching tables
    discardAllChanges()
    clearSelection()

    selectedTable.value = tableName
    currentPage.value = 1
    filters.value = []
    orderDir.value = 'asc'
    rawSqlMode.value = false

    await Promise.all([loadColumns(), loadForeignKeys()])
    await loadData()
  }

  async function loadForeignKeys() {
    if (!projectPath.value || !selectedTable.value) {
      foreignKeys.value = new Map()
      return
    }

    try {
      const fks = await window.electronAPI.databaseGetForeignKeys(
        projectPath.value,
        selectedTable.value,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )
      const map = new Map<string, ForeignKeyInfo>()
      for (const fk of fks) {
        map.set(fk.column, fk)
      }
      foreignKeys.value = map
    } catch {
      foreignKeys.value = new Map()
    }
  }

  async function loadColumns() {
    if (!projectPath.value || !selectedTable.value) return

    try {
      columns.value = await window.electronAPI.databaseGetColumns(
        projectPath.value,
        selectedTable.value,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )

      const primaryColumn = columns.value.find((c) => c.isPrimary)
      if (primaryColumn) {
        orderBy.value = primaryColumn.name
      } else if (columns.value.length > 0) {
        orderBy.value = columns.value[0].name
      } else {
        orderBy.value = ''
      }
    } catch (err) {
      console.error('Failed to load columns:', err)
      columns.value = []
      orderBy.value = ''
    }
  }

  async function loadData() {
    if (!projectPath.value || !selectedTable.value) return

    isLoadingData.value = true
    error.value = null

    try {
      const plainFilters =
        filters.value.length > 0 ? JSON.parse(JSON.stringify(filters.value)) : undefined

      const options: QueryOptions = {
        page: currentPage.value,
        perPage: perPage.value,
        orderBy: orderBy.value,
        orderDir: orderDir.value,
        filters: plainFilters
      }

      const result = await window.electronAPI.databaseGetData(
        projectPath.value,
        selectedTable.value,
        options,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )

      rows.value = result.rows
      totalRows.value = result.total
      lastSql.value = result.sql
      lastExecutionTime.value = result.executionTime

      if (columns.value.length === 0 && result.columns.length > 0) {
        columns.value = result.columns.map((name) => ({
          name,
          type: 'unknown',
          nullable: true,
          default: null,
          isPrimary: false
        }))
      }
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load data'
      rows.value = []
      totalRows.value = 0
    } finally {
      isLoadingData.value = false
    }
  }

  async function executeRawSql() {
    if (!projectPath.value || !rawSql.value.trim()) return

    isExecutingQuery.value = true
    error.value = null

    try {
      const result = await window.electronAPI.databaseExecuteRaw(
        projectPath.value,
        rawSql.value,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )

      rows.value = result.rows
      totalRows.value = result.total
      columns.value = result.columns.map((name) => ({
        name,
        type: 'unknown',
        nullable: true,
        default: null,
        isPrimary: false
      }))
      lastSql.value = result.sql
      lastExecutionTime.value = result.executionTime
      currentPage.value = 1
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Query execution failed'
      rows.value = []
      totalRows.value = 0
      columns.value = []
    } finally {
      isExecutingQuery.value = false
    }
  }

  function setSort(column: string) {
    if (orderBy.value === column) {
      orderDir.value = orderDir.value === 'asc' ? 'desc' : 'asc'
    } else {
      orderBy.value = column
      orderDir.value = 'asc'
    }
    currentPage.value = 1
    loadData()
  }

  function setPage(page: number) {
    if (page >= 1 && page <= totalPages.value) {
      currentPage.value = page
      loadData()
    }
  }

  function nextPage() {
    if (hasNextPage.value) {
      setPage(currentPage.value + 1)
    }
  }

  function prevPage() {
    if (hasPrevPage.value) {
      setPage(currentPage.value - 1)
    }
  }

  function setOffset(newOffset: number) {
    const validOffset = Math.max(0, Math.min(newOffset, Math.max(0, totalRows.value - 1)))
    currentPage.value = Math.floor(validOffset / perPage.value) + 1
    loadData()
  }

  function setLimit(newLimit: number) {
    const validLimit = Math.max(1, Math.min(newLimit, 1000))
    const currentOffset = (currentPage.value - 1) * perPage.value
    perPage.value = validLimit
    currentPage.value = Math.floor(currentOffset / validLimit) + 1
    loadData()
  }

  function addFilter(filter: FilterCondition) {
    filters.value.push(filter)
  }

  function removeFilter(index: number) {
    filters.value.splice(index, 1)
  }

  function clearFilters() {
    filters.value = []
    currentPage.value = 1
    loadData()
  }

  function applyFilters() {
    currentPage.value = 1
    loadData()
  }

  function toggleFilters() {
    showFilters.value = !showFilters.value
  }

  function toggleRawSqlMode() {
    rawSqlMode.value = !rawSqlMode.value
    if (!rawSqlMode.value) {
      if (selectedTable.value) {
        loadData()
      }
    }
  }

  function setRawSql(sql: string) {
    rawSql.value = sql
  }

  async function refresh() {
    if (rawSqlMode.value) {
      await executeRawSql()
    } else if (selectedTable.value) {
      await loadData()
    } else {
      await loadTables()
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

  async function switchConnection(conn: AvailableConnection | null) {
    selectedConnection.value = conn
    // Reset table state
    selectedTable.value = null
    columns.value = []
    rows.value = []
    totalRows.value = 0
    filters.value = []
    foreignKeys.value = new Map()
    discardAllChanges()
    clearSelection()
    // Reload for the new connection
    await loadConnectionInfo()
    await loadTables()
  }

  function reset() {
    tables.value = []
    selectedTable.value = null
    columns.value = []
    rows.value = []
    totalRows.value = 0
    currentPage.value = 1
    orderBy.value = ''
    orderDir.value = 'asc'
    filters.value = []
    showFilters.value = false
    rawSqlMode.value = false
    rawSql.value = ''
    error.value = null
    lastSql.value = ''
    lastExecutionTime.value = 0
    // Reset FK and navigation state
    foreignKeys.value = new Map()
    jumpedToRowKey.value = null
    // Reset connection switcher state
    availableConnections.value = []
    selectedConnection.value = null
    defaultConnectionName.value = null
    // Reset activity state
    activityEntries.value = []
    activityError.value = null
    // Reset editing state
    selectedRowKeys.value = []
    lastSelectedRowKey.value = null
    editingCell.value = null
    editingValue.value = ''
    pendingUpdates.value = new Map()
    pendingInserts.value = new Map()
    pendingDeletes.value = new Set()
    isCommitting.value = false
    commitError.value = null
    inspectorOpen.value = false
    inspectorRowKey.value = null
  }

  // ============ Activity Timeline Actions ============

  async function loadActivity() {
    if (!projectPath.value) return

    isLoadingActivity.value = true
    activityError.value = null

    try {
      const result = await window.electronAPI.databaseGetRecentActivity(
        projectPath.value,
        {
          hoursBack: activityHoursBack.value
        },
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )
      activityEntries.value = result.entries
    } catch (err) {
      activityError.value = err instanceof Error ? err.message : 'Failed to load activity'
      activityEntries.value = []
    } finally {
      isLoadingActivity.value = false
    }
  }

  function setActivityTimeRange(value: number) {
    activityTimeRange.value = value
    loadActivity()
  }

  function setActivityTimeUnit(unit: 'minutes' | 'hours' | 'days') {
    activityTimeUnit.value = unit
    loadActivity()
  }

  function toggleActivityAutoRefresh() {
    activityAutoRefresh.value = !activityAutoRefresh.value
  }

  function navigateToRecord(
    tableName: string,
    recordId: number | string,
    targetColumn: string = 'id'
  ) {
    // Same as selectTable: pending edits and the selection belong to the table
    // being left, and would otherwise be committed against the new one
    discardAllChanges()
    clearSelection()

    selectedTable.value = tableName
    currentPage.value = 1
    filters.value = [{ column: targetColumn, operator: '=', value: String(recordId) }]
    showFilters.value = true
    rawSqlMode.value = false

    Promise.all([loadColumns(), loadForeignKeys()]).then(async () => {
      await loadData()
      if (rows.value.length > 0) {
        jumpedToRowKey.value = getRowKey(rows.value[0])
        setTimeout(() => {
          jumpedToRowKey.value = null
        }, 3000)
      }
    })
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
    if (!isEditable.value) return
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

  function discardAllChanges() {
    pendingUpdates.value = new Map()
    pendingInserts.value = new Map()
    pendingDeletes.value = new Set()
    editingCell.value = null
    commitError.value = null
  }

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

  function notifyCommitFailed(message: string) {
    notify({
      kind: 'error',
      scope: 'database',
      message: `Commit failed: ${message}`,
      action: { label: 'Retry', run: () => commitChanges() }
    })
  }

  async function commitChanges() {
    if (!projectPath.value || !selectedTable.value || !hasPendingChanges.value) return

    isCommitting.value = true
    commitError.value = null
    const changes =
      pendingInserts.value.size + pendingUpdates.value.size + pendingDeletes.value.size

    try {
      const payload: DatabaseCommitPayload = {
        table: selectedTable.value,
        inserts: [...pendingInserts.value.values()].map((i) => ({
          values: JSON.parse(JSON.stringify(i.values))
        })),
        updates: [...pendingUpdates.value.values()].map((u) => ({
          primaryKey: JSON.parse(JSON.stringify(u.primaryKey)),
          changes: Object.fromEntries(
            Object.entries(u.edits).map(([col, edit]: [string, CellEdit]) => [
              col,
              edit.isNull ? null : edit.newValue
            ])
          )
        })),
        deletes: [...pendingDeletes.value].map((key) => ({
          primaryKey: JSON.parse(JSON.stringify(parsePrimaryKey(key)))
        }))
      }

      const result = await window.electronAPI.databaseCommitChanges(
        projectPath.value,
        payload,
        getSshForIpc(),
        effectiveConnectionName.value,
        effectiveDatabaseOverride.value
      )

      if (!result.success) {
        commitError.value = result.errors.join('; ')
        notifyCommitFailed(commitError.value)
        return
      }

      // Clear all pending changes and reload
      discardAllChanges()
      clearSelection()
      await loadData()
      notify({
        kind: 'success',
        scope: 'database',
        message: `${changes} change${changes === 1 ? '' : 's'} committed`
      })
    } catch (err) {
      commitError.value = err instanceof Error ? err.message : 'Commit failed'
      notifyCommitFailed(commitError.value)
    } finally {
      isCommitting.value = false
    }
  }

  return {
    // State
    isOpen,
    connectionInfo,
    tables,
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
    isLoadingTables,
    isLoadingData,
    isExecutingQuery,
    error,
    projectPath,
    lastSql,
    lastExecutionTime,

    // Connection switcher state
    availableConnections,
    selectedConnection,
    defaultConnectionName,
    isLoadingConnections,

    // Activity Timeline state
    activityEntries,
    activityTimeRange,
    activityTimeUnit,
    activityAutoRefresh,
    isLoadingActivity,
    activityError,

    // Editing state
    selectedRowKeys,
    editingCell,
    editingValue,
    pendingUpdates,
    pendingInserts,
    pendingDeletes,
    isCommitting,
    commitError,

    // Row inspector state
    inspectorOpen,
    inspectorRowKey,

    // Computed
    totalPages,
    hasNextPage,
    hasPrevPage,
    offset,
    isEditable,
    primaryKeyColumns,
    hasPendingChanges,
    pendingChangeCount,

    // Actions
    openPanel,
    closePanel,
    togglePanel,
    setProjectPath,
    loadConnectionInfo,
    loadTables,
    selectTable,
    loadColumns,
    loadData,
    executeRawSql,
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
    toggleRawSqlMode,
    setRawSql,
    refresh,
    reset,

    // Connection switcher actions
    loadAvailableConnections,
    switchConnection,

    // Activity Timeline actions
    loadActivity,
    setActivityTimeRange,
    setActivityTimeUnit,
    toggleActivityAutoRefresh,
    navigateToRecord,
    navigateToForeignKey,

    // Editing actions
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

    // Row inspector actions
    openInspector,
    closeInspector,
    stepInspector
  }
})

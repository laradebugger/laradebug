import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  TableInfo,
  ColumnInfo,
  ConnectionInfo,
  QueryOptions,
  FilterCondition,
  ActivityTimelineEntry,
  SshSettings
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

  // Project path (needed for API calls)
  const projectPath = ref<string | null>(null)

  // SSH settings (when execution target is remote)
  const sshSettings = ref<SshSettings | null>(null)

  // Activity Timeline state
  const activityEntries = ref<ActivityTimelineEntry[]>([])
  const activityTimeRange = ref<number>(1)
  const activityTimeUnit = ref<'minutes' | 'hours' | 'days'>('hours')
  const activityAutoRefresh = ref(false)
  const isLoadingActivity = ref(false)
  const activityError = ref<string | null>(null)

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

  // Computed
  const totalPages = computed(() => Math.ceil(totalRows.value / perPage.value))
  const hasNextPage = computed(() => currentPage.value < totalPages.value)
  const hasPrevPage = computed(() => currentPage.value > 1)
  const offset = computed(() => (currentPage.value - 1) * perPage.value)

  // Actions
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
    // Reset state when project or SSH settings change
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
      connectionInfo.value = await window.electronAPI.databaseGetConnectionInfo(projectPath.value, getSshForIpc())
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
      tables.value = await window.electronAPI.databaseGetTables(projectPath.value, getSshForIpc())
    } catch (err) {
      error.value = err instanceof Error ? err.message : 'Failed to load tables'
      tables.value = []
    } finally {
      isLoadingTables.value = false
    }
  }

  async function selectTable(tableName: string) {
    if (!projectPath.value) return

    selectedTable.value = tableName
    currentPage.value = 1
    filters.value = []
    orderDir.value = 'asc'
    rawSqlMode.value = false

    // Load columns first to determine proper orderBy column
    await loadColumns()
    // Then load data with the correct orderBy
    await loadData()
  }

  async function loadColumns() {
    if (!projectPath.value || !selectedTable.value) return

    try {
      columns.value = await window.electronAPI.databaseGetColumns(
        projectPath.value,
        selectedTable.value,
        getSshForIpc()
      )

      // Set default orderBy to first primary key or first column
      const primaryColumn = columns.value.find((c) => c.isPrimary)
      if (primaryColumn) {
        orderBy.value = primaryColumn.name
      } else if (columns.value.length > 0) {
        orderBy.value = columns.value[0].name
      } else {
        // Fallback - will be handled by backend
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
      // Convert Vue reactive proxies to plain objects for IPC serialization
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
        getSshForIpc()
      )

      rows.value = result.rows
      totalRows.value = result.total
      lastSql.value = result.sql
      lastExecutionTime.value = result.executionTime

      // Update columns from result if not already loaded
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
      const result = await window.electronAPI.databaseExecuteRaw(projectPath.value, rawSql.value, getSshForIpc())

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
      // Toggle direction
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
    // Recalculate page to maintain approximate offset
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
      // When exiting raw SQL mode, reload table data if a table is selected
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
    // Reset activity state
    activityEntries.value = []
    activityError.value = null
  }

  // Activity Timeline actions
  async function loadActivity() {
    if (!projectPath.value) return

    isLoadingActivity.value = true
    activityError.value = null

    try {
      const result = await window.electronAPI.databaseGetRecentActivity(projectPath.value, {
        hoursBack: activityHoursBack.value
      }, getSshForIpc())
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

  function navigateToRecord(tableName: string, recordId: number | string) {
    // Select the table
    selectedTable.value = tableName
    // Set filter to find the specific record
    filters.value = [{ column: 'id', operator: '=', value: String(recordId) }]
    // Ensure we're not in raw SQL mode
    rawSqlMode.value = false
    // Load columns first, then data
    loadColumns().then(() => loadData())
  }

  return {
    // State
    isOpen,
    connectionInfo,
    tables,
    selectedTable,
    columns,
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

    // Activity Timeline state
    activityEntries,
    activityTimeRange,
    activityTimeUnit,
    activityAutoRefresh,
    isLoadingActivity,
    activityError,

    // Computed
    totalPages,
    hasNextPage,
    hasPrevPage,
    offset,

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

    // Activity Timeline actions
    loadActivity,
    setActivityTimeRange,
    setActivityTimeUnit,
    toggleActivityAutoRefresh,
    navigateToRecord
  }
})

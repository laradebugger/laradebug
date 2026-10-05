import type {
  ColumnInfo,
  FilterCondition,
  ForeignKeyInfo,
  PendingUpdate,
  PendingInsert,
  DbQueryResult,
  ActivityTimelineEntry,
  ActivityBatchResult,
  SqlProposal
} from '@shared/types'

/**
 * The drawer's tabs. A table tab carries everything the grid shows and edits for one table;
 * a SQL tab a query and its last result. The store exposes the active tab's fields through a
 * façade so the grid and its editors read the same names they always did.
 */
export type FkLabels = Record<string, Record<string, string>> // column → id → label

interface TabBase {
  id: string
}

export interface TableTab extends TabBase {
  kind: 'table'
  table: string
  columns: ColumnInfo[]
  foreignKeys: Map<string, ForeignKeyInfo>
  rows: Record<string, unknown>[]
  totalRows: number
  fkLabels: FkLabels
  page: number
  perPage: number
  orderBy: string
  orderDir: 'asc' | 'desc'
  filters: FilterCondition[]
  showFilters: boolean
  pendingUpdates: Map<string, PendingUpdate>
  pendingInserts: Map<string, PendingInsert>
  pendingDeletes: Set<string>
  selectedRowKeys: string[]
  lastSql: string
  ms: number
  loading: boolean
  committing: boolean
  /** Columns and foreign keys fetched once; a page load before that fetches them first */
  loaded: boolean
  /** Bumped on every load; a reply with an older token is dropped */
  token: number
}

export interface SqlTab extends TabBase {
  kind: 'sql'
  sql: string
  result: DbQueryResult | null
  explain: DbQueryResult | null
  ms: number
  running: boolean
  token: number
  /** The ask line's answers, newest first, ten at most; `shown` is the one under the editor */
  proposals: SqlProposal[]
  shown: number | null
  asking: boolean
  askToken: number
  askTables: string[] // tables the user added to the ask beyond the ones the query names
}

/** What changed across the database in a range: loaded on demand, a few tables per call */
export interface ActivityTab extends TabBase {
  kind: 'activity'
  range: number
  unit: 'seconds' | 'minutes' | 'hours' | 'days'
  entries: ActivityTimelineEntry[]
  skipped: ActivityBatchResult['skipped']
  limited: string[]
  status: 'idle' | 'loading' | 'cancelled' | 'done'
  progress: { done: number; total: number; ms: number } | null
  /** The batch in flight, for cancel */
  runId: string | null
}

export type DbTab = TableTab | SqlTab | ActivityTab

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)

export function newTableTab(table: string): TableTab {
  return {
    id: newId(),
    kind: 'table',
    table,
    columns: [],
    foreignKeys: new Map(),
    rows: [],
    totalRows: 0,
    fkLabels: {},
    page: 1,
    perPage: 50,
    orderBy: '',
    orderDir: 'asc',
    filters: [],
    showFilters: false,
    pendingUpdates: new Map(),
    pendingInserts: new Map(),
    pendingDeletes: new Set(),
    selectedRowKeys: [],
    lastSql: '',
    ms: 0,
    loading: false,
    committing: false,
    loaded: false,
    token: 0
  }
}

export function newSqlTab(sql = ''): SqlTab {
  return {
    id: newId(),
    kind: 'sql',
    sql,
    result: null,
    explain: null,
    ms: 0,
    running: false,
    token: 0,
    proposals: [],
    shown: null,
    asking: false,
    askToken: 0,
    askTables: []
  }
}

export function newActivityTab(): ActivityTab {
  return {
    id: newId(),
    kind: 'activity',
    range: 1,
    unit: 'hours',
    entries: [],
    skipped: [],
    limited: [],
    status: 'idle',
    progress: null,
    runId: null
  }
}

const TITLE_MAX = 24

export function tabTitle(tab: DbTab): string {
  if (tab.kind === 'table') return tab.table
  if (tab.kind === 'activity') return 'Activity'
  const line = tab.sql.trim().split('\n')[0]?.trim() ?? ''
  if (!line) return 'SQL'
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX).trimEnd()} …` : line
}

export function editCount(tab: DbTab): number {
  if (tab.kind !== 'table') return 0
  return tab.pendingUpdates.size + tab.pendingInserts.size + tab.pendingDeletes.size
}

export function isDirty(tab: DbTab): boolean {
  return editCount(tab) > 0
}

/** A raw result has names only; the grid wants ColumnInfo */
export function sqlColumns(result: DbQueryResult): ColumnInfo[] {
  return result.columns.map((name) => ({
    name,
    type: 'unknown',
    nullable: true,
    default: null,
    isPrimary: false
  }))
}

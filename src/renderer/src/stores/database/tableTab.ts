import type {
  SshSettings,
  QueryOptions,
  ForeignKeyInfo,
  DatabaseCommitPayload,
  CellEdit
} from '@shared/types'
import type { TableTab } from './tabs'

/** What every database call needs besides its own arguments: the project and the connection */
export interface DbContext {
  projectPath: string
  ssh?: SshSettings
  connection?: string
  database?: string
}

const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v))

/**
 * Columns and foreign keys; the sort defaults to the primary key. Resolves false when the tab
 * was closed or re-targeted meanwhile (its token moved), in which case nothing was written.
 */
async function loadMeta(ctx: DbContext, tab: TableTab): Promise<boolean> {
  const token = tab.token
  const api = window.electronAPI
  const [columns, fks] = await Promise.all([
    api.databaseGetColumns(ctx.projectPath, tab.table, ctx.ssh, ctx.connection, ctx.database),
    api
      .databaseGetForeignKeys(ctx.projectPath, tab.table, ctx.ssh, ctx.connection, ctx.database)
      .catch(() => [] as ForeignKeyInfo[])
  ])
  if (token !== tab.token) return false
  tab.columns = columns
  tab.foreignKeys = new Map(fks.map((fk) => [fk.column, fk]))
  if (!tab.orderBy) {
    tab.orderBy = columns.find((c) => c.isPrimary)?.name ?? columns[0]?.name ?? ''
  }
  return true
}

/** One page for the tab's page, sort and filters. A reply older than the latest load is dropped. */
export async function loadPage(ctx: DbContext, tab: TableTab): Promise<void> {
  const token = ++tab.token
  tab.loading = true
  const options: QueryOptions = {
    page: tab.page,
    perPage: tab.perPage,
    orderBy: tab.orderBy,
    orderDir: tab.orderDir,
    filters: tab.filters.length > 0 ? plain(tab.filters) : undefined
  }
  try {
    const result = await window.electronAPI.databaseGetData(
      ctx.projectPath,
      tab.table,
      options,
      ctx.ssh,
      ctx.connection,
      ctx.database
    )
    if (token !== tab.token) return
    tab.rows = result.rows
    tab.totalRows = result.total
    tab.lastSql = result.sql
    tab.ms = result.executionTime
    tab.loaded = true
    tab.fkLabels = {}
    void loadFkLabels(ctx, tab) // the grid shows ids until these land
    if (tab.columns.length === 0 && result.columns.length > 0) {
      tab.columns = result.columns.map((name) => ({
        name,
        type: 'unknown',
        nullable: true,
        default: null,
        isPrimary: false
      }))
    }
  } catch (err) {
    if (token === tab.token) {
      tab.rows = []
      tab.totalRows = 0
    }
    throw err
  } finally {
    if (token === tab.token) tab.loading = false
  }
}

/** Meta when the tab has none, then the page; `loaded` is set by the page that comes back */
export async function loadTableTab(ctx: DbContext, tab: TableTab): Promise<void> {
  if (tab.columns.length === 0) {
    tab.loading = true
    let current: boolean
    try {
      current = await loadMeta(ctx, tab)
    } catch (err) {
      tab.loading = false
      throw err
    }
    if (!current) {
      tab.loading = false
      return
    }
  }
  await loadPage(ctx, tab)
}

/** The labels of the page's foreign keys, one call per FK column; a newer page drops the reply */
export async function loadFkLabels(ctx: DbContext, tab: TableTab): Promise<void> {
  const token = tab.token
  const api = window.electronAPI
  const jobs = [...tab.foreignKeys.values()].map(async (fk) => {
    const ids = [
      ...new Set(tab.rows.map((r) => r[fk.column]).filter((v) => v !== null && v !== undefined))
    ] as (string | number)[]
    if (ids.length === 0) return
    try {
      const labels = await api.databaseGetFkLabels(
        ctx.projectPath,
        { table: fk.referencedTable, keyColumn: fk.referencedColumn, ids },
        ctx.ssh,
        ctx.connection,
        ctx.database
      )
      if (token !== tab.token) return
      tab.fkLabels = { ...tab.fkLabels, [fk.column]: labels }
    } catch {
      // labels are a convenience; the id stays
    }
  })
  await Promise.all(jobs)
}

export function payloadFor(tab: TableTab): DatabaseCommitPayload {
  return {
    table: tab.table,
    inserts: [...tab.pendingInserts.values()].map((i) => ({ values: plain(i.values) })),
    updates: [...tab.pendingUpdates.values()].map((u) => ({
      primaryKey: plain(u.primaryKey),
      changes: Object.fromEntries(
        Object.entries(u.edits).map(([col, edit]: [string, CellEdit]) => [
          col,
          edit.isNull ? null : edit.newValue
        ])
      )
    })),
    deletes: [...tab.pendingDeletes].map((key) => ({ primaryKey: plain(JSON.parse(key)) }))
  }
}

export type CommitOutcome =
  | { ok: true; count: number; reloadFailed?: string }
  | { ok: false; message: string }

/**
 * Commits the tab's pending edits; on success they are cleared and the page reloaded. A reload
 * that fails after a successful commit is reported as such, never as a failed commit.
 */
export async function commitTab(ctx: DbContext, tab: TableTab): Promise<CommitOutcome> {
  const count = tab.pendingInserts.size + tab.pendingUpdates.size + tab.pendingDeletes.size
  if (count === 0) return { ok: true, count: 0 }
  tab.committing = true
  try {
    const result = await window.electronAPI.databaseCommitChanges(
      ctx.projectPath,
      payloadFor(tab),
      ctx.ssh,
      ctx.connection,
      ctx.database
    )
    if (!result.success) return { ok: false, message: result.errors.join('; ') }
  } catch (err) {
    tab.committing = false
    return { ok: false, message: err instanceof Error ? err.message : 'Commit failed' }
  }
  tab.pendingUpdates = new Map()
  tab.pendingInserts = new Map()
  tab.pendingDeletes = new Set()
  tab.selectedRowKeys = []
  tab.committing = false
  try {
    await loadPage(ctx, tab)
  } catch (err) {
    return { ok: true, count, reloadFailed: err instanceof Error ? err.message : String(err) }
  }
  return { ok: true, count }
}

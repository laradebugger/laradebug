import type { TableInfo } from '@shared/types'
import type { ActivityTab } from './tabs'
import type { DbContext } from './tableTab'

export const BATCH = 5

/** Framework tables nobody means when asking what changed */
const SYSTEM_TABLES = new Set([
  'migrations',
  'failed_jobs',
  'password_resets',
  'password_reset_tokens',
  'personal_access_tokens',
  'cache',
  'cache_locks',
  'jobs',
  'job_batches',
  'sessions'
])

/** The tables worth asking: those with a created_at or updated_at, minus the framework's */
export function activityTables(tables: TableInfo[]): string[] {
  return tables
    .filter((t) => (t.timestamps?.length ?? 0) > 0)
    .filter((t) => !SYSTEM_TABLES.has(t.name) && !t.name.startsWith('telescope_'))
    .map((t) => t.name)
}

const newRunId = (): string => `db-activity-${crypto.randomUUID()}`

/** Loads what changed in the range, five tables per runner call, until done or cancelled */
export async function loadActivity(
  ctx: DbContext,
  tab: ActivityTab,
  tables: string[]
): Promise<void> {
  if (tab.status === 'loading') return
  const api = window.electronAPI
  tab.status = 'loading'
  tab.entries = []
  tab.skipped = []
  tab.limited = []
  tab.progress = { done: 0, total: tables.length, ms: 0 }
  const started = Date.now()
  for (let i = 0; i < tables.length; i += BATCH) {
    if (tab.status !== 'loading') break
    const batch = tables.slice(i, i + BATCH)
    const runId = newRunId()
    tab.runId = runId
    try {
      const result = await api.databaseActivityBatch(
        ctx.projectPath,
        { runId, tables: batch, amount: tab.range, unit: tab.unit },
        ctx.ssh,
        ctx.connection,
        ctx.database
      )
      if (tab.runId !== runId) break // cancelled meanwhile
      tab.entries = [...tab.entries, ...result.entries].sort((a, b) =>
        a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0
      )
      tab.skipped = [...tab.skipped, ...result.skipped]
      tab.limited = [...tab.limited, ...result.limited]
    } catch (err) {
      if (tab.runId !== runId) break
      const message = err instanceof Error ? err.message : String(err)
      tab.skipped = [
        ...tab.skipped,
        ...batch.map((table) => ({ table, reason: 'error' as const, message }))
      ]
    }
    tab.progress = {
      done: Math.min(i + BATCH, tables.length),
      total: tables.length,
      ms: Date.now() - started
    }
  }
  tab.runId = null
  if (tab.status === 'loading') tab.status = 'done'
}

/** Stops issuing batches and kills the one in flight; what was loaded stays */
export function cancelActivity(tab: ActivityTab): void {
  if (tab.status !== 'loading') return
  tab.status = 'cancelled'
  const inFlight = tab.runId
  tab.runId = null
  if (inFlight) void window.electronAPI.databaseCancel(inFlight)
}

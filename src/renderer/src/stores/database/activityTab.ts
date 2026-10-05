import type { TableInfo, ActivityTimelineEntry } from '@shared/types'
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

// Each load owns a generation: a loop whose generation moved on (cancelled, then loaded again)
// writes nothing more, however late its killed batch settles
const generations = new WeakMap<ActivityTab, number>()

const byNewest = (a: ActivityTimelineEntry, b: ActivityTimelineEntry): number =>
  a.timestamp < b.timestamp ? 1 : a.timestamp > b.timestamp ? -1 : 0

/**
 * Loads what changed in the range, five tables per runner call, until done or cancelled. With
 * `append` (a retry of skipped tables) what was loaded stays and the retried tables leave `skipped`.
 */
export async function loadActivity(
  ctx: DbContext,
  tab: ActivityTab,
  tables: string[],
  options: { append?: boolean } = {}
): Promise<void> {
  if (tab.status === 'loading') return
  const api = window.electronAPI
  const generation = (generations.get(tab) ?? 0) + 1
  generations.set(tab, generation)
  const mine = () => generations.get(tab) === generation
  tab.status = 'loading'
  if (options.append) {
    const retried = new Set(tables)
    tab.skipped = tab.skipped.filter((s) => !retried.has(s.table))
  } else {
    tab.entries = []
    tab.skipped = []
    tab.limited = []
  }
  const total = options.append ? (tab.progress?.total ?? tables.length) : tables.length
  const doneBefore = options.append ? Math.max(0, total - tables.length) : 0
  tab.progress = { done: doneBefore, total, ms: 0 }
  const started = Date.now()
  for (let i = 0; i < tables.length; i += BATCH) {
    if (!mine() || tab.status !== 'loading') break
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
      if (!mine() || tab.runId !== runId) break // cancelled, or loaded again, meanwhile
      tab.entries = [...tab.entries, ...result.entries].sort(byNewest)
      tab.skipped = [...tab.skipped, ...result.skipped]
      tab.limited = [...new Set([...tab.limited, ...result.limited])]
    } catch (err) {
      if (!mine() || tab.runId !== runId) break
      const message = err instanceof Error ? err.message : String(err)
      tab.skipped = [
        ...tab.skipped,
        ...batch.map((table) => ({ table, reason: 'error' as const, message }))
      ]
    }
    tab.progress = {
      done: doneBefore + Math.min(i + BATCH, tables.length),
      total,
      ms: Date.now() - started
    }
  }
  if (!mine()) return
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

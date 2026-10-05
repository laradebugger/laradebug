import type { SqlTab } from './tabs'
import type { DbContext } from './tableTab'
import type { TableDescription } from '@shared/types'
import { statementKind as classify } from '@shared/sql'
import { notify } from '../noticeStore'

const PROPOSALS_MAX = 10

/** Read or write for the toolbar's badge; `empty` for nothing to run. DDL and several statements count as writes. */
export function statementKind(sql: string): 'read' | 'write' | 'empty' {
  const kind = classify(sql)
  return kind === 'empty' ? 'empty' : kind === 'read' ? 'read' : 'write'
}

/** Runs the tab's SQL. A failure throws and leaves the previous result in place. */
export async function runSql(ctx: DbContext, tab: SqlTab): Promise<void> {
  if (!tab.sql.trim()) return
  const token = ++tab.token
  tab.running = true
  try {
    const result = await window.electronAPI.databaseExecuteRaw(
      ctx.projectPath,
      tab.sql,
      ctx.ssh,
      ctx.connection,
      ctx.database
    )
    if (token !== tab.token) return
    tab.result = result
    tab.explain = null
    tab.ms = result.executionTime
  } finally {
    if (token === tab.token) tab.running = false
  }
}

/** The driver's plan for the tab's SQL, kept beside the result. A failure throws. */
export async function explainSql(ctx: DbContext, tab: SqlTab): Promise<void> {
  if (!tab.sql.trim()) return
  const token = ++tab.token
  tab.running = true
  try {
    const plan = await window.electronAPI.databaseExplain(
      ctx.projectPath,
      tab.sql,
      ctx.ssh,
      ctx.connection,
      ctx.database
    )
    if (token !== tab.token) return
    tab.explain = plan
  } finally {
    if (token === tab.token) tab.running = false
  }
}

/**
 * Asks the data under the SQL editor: one request with the query, the tables' shape and the
 * tab's earlier asks; the answer goes in front of the tab's proposals and is shown. A reply that
 * arrives after a newer ask is dropped; a failure is a notice and leaves the tab as it was.
 */
export async function proposeSql(
  _ctx: DbContext,
  tab: SqlTab,
  ask: string,
  tables: TableDescription[],
  driver: string
): Promise<void> {
  const token = ++tab.askToken
  tab.asking = true
  try {
    // Plain data across IPC: the tab and the cached descriptions are reactive proxies
    const request = JSON.parse(
      JSON.stringify({
        sql: tab.sql,
        ask,
        tables,
        earlier: tab.proposals.map((p) => ({ ask: p.ask, sql: p.sql })),
        driver
      })
    )
    const reply = await window.electronAPI.aiProposeSql(request)
    if (token !== tab.askToken) return
    if ('error' in reply) {
      notify({ kind: 'error', scope: 'database', message: `The ask failed: ${reply.error}` })
      return
    }
    tab.proposals = [
      { ask, explanation: reply.explanation, sql: reply.sql, at: new Date().toISOString() },
      ...tab.proposals
    ].slice(0, PROPOSALS_MAX)
    tab.shown = 0
  } catch (error) {
    if (token !== tab.askToken) return
    notify({
      kind: 'error',
      scope: 'database',
      message: `The ask failed: ${error instanceof Error ? error.message : String(error)}`
    })
  } finally {
    if (token === tab.askToken) tab.asking = false
  }
}

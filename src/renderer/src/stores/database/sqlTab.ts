import type { SqlTab } from './tabs'
import type { DbContext } from './tableTab'
import { statementKind as classify } from '@shared/sql'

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

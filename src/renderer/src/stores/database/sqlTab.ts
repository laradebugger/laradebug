import type { SqlTab } from './tabs'
import type { DbContext } from './tableTab'

const READ = /^(select|show|describe|desc|explain|pragma|with|values)\b/i

/** Read or write, by the first keyword after comments; `empty` for nothing to run */
export function statementKind(sql: string): 'read' | 'write' | 'empty' {
  const body = sql
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/--.*$/gm, '')
    .trim()
  if (!body) return 'empty'
  return READ.test(body) ? 'read' : 'write'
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

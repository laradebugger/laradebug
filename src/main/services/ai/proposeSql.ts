import type { ProposeSqlRequest } from '../../../shared/types'
import { formatAttachments } from './attachments'

/**
 * The SQL tab's ask line: one request, one answer — a line of explanation and the complete
 * query. Not the conversation; the tab keeps its own short history and sends it along.
 */
const EXPLANATION_MAX = 200
const TEXT_MAX = 400

export function buildProposalMessages(
  r: ProposeSqlRequest
): { role: 'system' | 'user'; content: string }[] {
  const system = `You rewrite SQL for a developer working in a Laravel project's ${r.driver} database.
Answer with one line that says what changed, then exactly one \`\`\`sql fence with the complete query — not a fragment. Keep what the user did not ask to change: the same tables, filters and ordering unless the ask is about them. Use the ${r.driver} dialect. No other text.`
  const schema = r.tables.length
    ? formatAttachments(
        r.tables.map((t) => ({
          kind: 'table' as const,
          table: t.table,
          columns: t.columns,
          foreignKeys: t.foreignKeys,
          rowCount: t.rowCount
        }))
      )
    : ''
  const earlier = r.earlier.length
    ? `Earlier asks on this query, newest first:\n${r.earlier
        .map(
          (e) =>
            `- ${e.ask}${e.sql ? `\n  \`\`\`sql\n  ${e.sql.replace(/\n/g, '\n  ')}\n  \`\`\`` : ''}`
        )
        .join('\n')}\n\n`
    : ''
  const user = `${schema ? `${schema}\n\n` : ''}The query as it is:\n\`\`\`sql\n${r.sql}\n\`\`\`\n\n${earlier}${r.ask}`
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ]
}

/** The explanation line and the first fence; no fence → the text, no query */
export function parseProposal(text: string): { explanation: string; sql: string | null } {
  const fence = /```(?:sql)?[^\n]*\n([\s\S]*?)```/i.exec(text)
  if (!fence) {
    const whole = text.trim()
    return {
      explanation: whole.length > TEXT_MAX ? `${whole.slice(0, TEXT_MAX)}…` : whole,
      sql: null
    }
  }
  const sql = fence[1].trim() || null
  const before = text.slice(0, fence.index).trim()
  const after = text.slice(fence.index + fence[0].length).trim()
  const source = before || after
  const line = source.split('\n').find((l) => l.trim()) ?? ''
  const explanation =
    line.trim().length > EXPLANATION_MAX ? `${line.trim().slice(0, EXPLANATION_MAX)}…` : line.trim()
  return { explanation, sql }
}

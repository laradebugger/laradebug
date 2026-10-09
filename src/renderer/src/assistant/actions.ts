import type { AIAttachment, AttachmentChip, ExecutionResult } from '@shared/types'

/**
 * The five `/` actions, described from what is attached so the menu reads
 * "Fix the warning on line 5 and run again" rather than "fix". Pure.
 */
export interface SlashAction {
  id: 'explain' | 'fix' | 'sql' | 'test' | 'clear'
  label: string
  description: string
  prompt: string | null // null: the action is handled by the app (/clear)
  aliases?: string[] // other names it answers to as you type (/clear was /new)
}

const queries = (n: number) => (n === 1 ? '1 query' : `${n} queries`)

function newestRun(chips: AttachmentChip[]): ExecutionResult | null {
  for (const c of chips) {
    if (c.attachment.kind === 'runs') {
      const full = [...c.attachment.runs].reverse().find((r) => r.result)
      if (full?.result) return full.result
    }
  }
  return null
}
const focusedResult = (chips: AttachmentChip[]) =>
  chips
    .map((c) => c.attachment)
    .find((a): a is Extract<AIAttachment, { kind: 'result' }> => a.kind === 'result') ?? null
const focusedQuery = (chips: AttachmentChip[]) =>
  chips
    .map((c) => c.attachment)
    .find((a): a is Extract<AIAttachment, { kind: 'query' }> => a.kind === 'query') ?? null

export function slashActions(chips: AttachmentChip[]): SlashAction[] {
  const result = focusedResult(chips)
  const run = newestRun(chips)
  const query = focusedQuery(chips)

  const selection = chips.find((c) => c.attachment.kind === 'selection')?.attachment
  const explain = result
    ? `What #${result.index} returned and why it ran ${queries(result.chips.queries)}`
    : selection?.kind === 'selection'
      ? `What ${selection.from === selection.to ? `line ${selection.from} does` : `lines ${selection.from}–${selection.to} do`}`
      : run
        ? 'What this run did'
        : 'What this code does'

  const warning = run?.blocks.find((b) => b.kind === 'warning')
  const exception =
    chips.find((c) => c.attachment.kind === 'exception')?.attachment.kind === 'exception'
      ? (
          chips.find((c) => c.attachment.kind === 'exception')!.attachment as Extract<
            AIAttachment,
            { kind: 'exception' }
          >
        ).exception
      : run?.exception
  const fix = exception
    ? `Fix the ${exception.class.split('\\').pop()} and run again`
    : warning && warning.kind === 'warning'
      ? `Fix the warning on line ${warning.line ?? '?'} and run again`
      : 'Fix what went wrong'

  const slowest =
    run && run.sqlQueries.length
      ? run.sqlQueries.reduce((best, q, i, all) => (all[best].time >= q.time ? best : i), 0)
      : -1
  const sql = query
    ? `Explain query ${query.index + 1} (EXPLAIN plan)`
    : slowest >= 0
      ? `Explain query ${slowest + 1} (EXPLAIN plan)`
      : null

  const actions: SlashAction[] = [
    {
      id: 'explain',
      label: '/explain',
      description: explain,
      prompt:
        'Explain the attached result or run: what it returned, every query it caused and why, and anything surprising.'
    },
    {
      id: 'fix',
      label: '/fix',
      description: fix,
      prompt: 'Fix it, run the fixed code in Tinker, and report what changed.'
    }
  ]
  if (sql) {
    actions.push({
      id: 'sql',
      label: '/sql',
      description: sql,
      prompt: `Run EXPLAIN for ${query ? 'the attached query' : `query ${slowest + 1} of the run`} through Tinker, explain the plan in plain words, and suggest an index only if it would help.`
    })
  }
  actions.push(
    {
      id: 'test',
      label: '/test',
      description: 'Write a test for this code',
      prompt:
        'Write a PHPUnit or Pest test for the attached code as a code block. Do not write files.'
    },
    {
      id: 'clear',
      label: '/clear',
      description: 'Clear the conversation (it stays in History)',
      prompt: null,
      aliases: ['new']
    }
  )
  return actions
}

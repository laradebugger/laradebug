import type {
  AIAttachment,
  AIMessage,
  ExecutionResult,
  SQLQuery,
  ValueNode
} from '../../../shared/types'
import { summarizeRun } from './runSummary'

/**
 * What the model reads for a user message: its attachments as one <context> block, then the
 * question. Every user message keeps its block in the thread, so earlier runs stay known.
 */
const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const queries = (n: number) => (n === 1 ? '1 query' : `${n} queries`)
const bindings = (q: SQLQuery) =>
  q.bindings.length ? ` (bindings: ${JSON.stringify(q.bindings)})` : ''
const queryList = (qs: SQLQuery[]) =>
  qs
    .map((q, i) => `${i + 1}. ${q.time} ms  ${q.query.replace(/\s+/g, ' ').trim()}${bindings(q)}`)
    .join('\n')

/** Mirrors utils/valueTree.summary for the kinds a header needs; main cannot import the renderer */
function valueSummary(v: ValueNode): string {
  const short = (name: string) => name.slice(name.lastIndexOf('\\') + 1)
  switch (v.t) {
    case 'collection':
      return `${short(v.class)} (${v.count})`
    case 'model':
      return `${short(v.class)} #${v.key ? String(v.key.value) : v.id}`
    case 'array':
      return `array (${v.count})`
    case 'object':
      return `${short(v.class)} #${v.id}`
    case 'string':
      return JSON.stringify(v.v.slice(0, 40))
    case 'int':
    case 'float':
      return String(v.v)
    case 'bool':
      return v.v ? 'true' : 'false'
    case 'null':
      return 'null'
    default:
      return v.t
  }
}

function runHeader(runId: string, r: ExecutionResult | undefined, line: string): string {
  const who = r?.source.kind === 'assistant' ? 'assistant' : 'user'
  if (!r) {
    // "error · boom" → "(user · error) — boom"
    const [status, ...rest] = line.split(' · ')
    return `## Run ${runId} (${who} · ${status})${rest.length ? ` — ${rest.join(' · ')}` : ''}`
  }
  return `## Run ${runId} (${who} · ${r.status} · ${r.executionTime} ms) — full`
}

/** One attachment as the model reads it */
function section(a: AIAttachment): string {
  switch (a.kind) {
    case 'code':
      return `## Code (${plural(a.lines, 'line')})\n${fence('php', a.text)}`
    case 'runs':
      return a.runs
        .map((r) =>
          r.full && r.result
            ? `${runHeader(r.runId, r.result, r.line)}\n${summarizeRun(r.result)}`
            : runHeader(r.runId, undefined, r.line)
        )
        .join('\n\n')
    case 'result': {
      const b = a.block
      const label = b.kind === 'expression' ? b.label : ''
      const value = b.kind === 'expression' && b.value ? ` → ${valueSummary(b.value)}` : ''
      const parts = [`## Result #${a.index} — \`${label}\`${value}`]
      if (a.queries.length) {
        parts.push(`${queries(a.queries.length)} · ${a.chips.queryMs} ms:\n${queryList(a.queries)}`)
      }
      if (a.requests.length) {
        parts.push(
          a.requests
            .map((r) => `request ${r.method} ${r.url} → ${r.statusCode ?? r.error}`)
            .join('\n')
        )
      }
      // The renderer bounded the JSON when it built the attachment; the dump is the fallback
      const body = a.json ?? (b.kind === 'expression' ? b.text : '')
      if (body) parts.push(fence(a.json ? 'json' : '', body))
      return parts.join('\n')
    }
    case 'query': {
      const o = a.query.origin
      const from = o
        ? o.block !== null
          ? `, from result #${o.block}, line ${o.line}`
          : `, line ${o.line}`
        : ''
      return `## Query ${a.index + 1} (${a.query.time} ms${from})\n${fence('sql', a.query.query)}\nbindings: ${JSON.stringify(a.query.bindings)}`
    }
    case 'request': {
      const r = a.request
      const parts = [
        `## Request ${r.method} ${r.url} → ${r.statusCode ?? r.error ?? '—'} (${r.duration ?? '?'} ms)`
      ]
      if (r.requestBody) parts.push(`request body:\n${fence('', r.requestBody)}`)
      if (r.responseBody) parts.push(`response body:\n${fence('', r.responseBody)}`)
      return parts.join('\n')
    }
    case 'warning':
      return a.block.kind === 'warning'
        ? `## Warning on line ${a.block.line ?? '?'}\n${a.block.message}`
        : ''
    case 'log':
      return `## Log [${a.entry.level.toUpperCase()} ${a.entry.timestamp}] ${a.entry.message}`
    case 'dump':
      return `## Dump (${a.event.type})\n${
        typeof a.event.content === 'string' ? a.event.content : JSON.stringify(a.event.content)
      }`
    case 'earlierRuns':
      return `## Earlier runs\n${a.runs
        .map(
          (r) =>
            `- ${r.status} · \`${r.code.replace(/\s+/g, ' ').trim().slice(0, 80)}\` → ${r.summary}`
        )
        .join('\n')}`
    case 'file': {
      const size =
        a.lines < a.totalLines ? `${a.lines} of ${a.totalLines} lines` : plural(a.lines, 'line')
      return `## File ${a.path} (${size})\n${fence('php', a.content)}`
    }
  }
}

export function formatAttachments(attachments: AIAttachment[]): string {
  if (attachments.length === 0) return ''
  return `<context>\n${attachments.map(section).filter(Boolean).join('\n\n')}\n</context>`
}

/** What the model reads for a user message: its context, then its question (or an action's prompt) */
export function renderUserMessage(m: AIMessage): string {
  const block = formatAttachments(m.attachments ?? [])
  const text = m.prompt ?? m.content
  return block ? `${block}\n\n${text}` : text
}

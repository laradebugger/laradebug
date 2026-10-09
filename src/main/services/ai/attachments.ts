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
const BODY_BYTES = 8192 // request/response bodies, dump text
const LINE_BYTES = 1024 // a log line, a warning
const QUERY_LIST = 20

/**
 * Project data is never trusted to stay inside its box: the fence is longer than any run of
 * backticks in the body, and a literal close tag is neutralised so nothing in a file, a response
 * or a dump can end the <context> block and pose as the user's question.
 */
function safe(text: string): string {
  return text.replace(/<\/context>/gi, '<\\/context>')
}
function fence(lang: string, body: string): string {
  const longest = Math.max(2, ...(body.match(/`+/g) ?? []).map((run) => run.length))
  const ticks = '`'.repeat(longest + 1)
  return `${ticks}${lang}\n${safe(body)}\n${ticks}`
}
function cut(text: string, limit: number, what: string): string {
  return text.length > limit ? `${text.slice(0, limit)}\n… cut at ${what}` : text
}
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`
const queries = (n: number) => (n === 1 ? '1 query' : `${n} queries`)
const bindings = (q: SQLQuery) =>
  q.bindings.length ? ` (bindings: ${JSON.stringify(q.bindings)})` : ''
function queryList(qs: SQLQuery[]): string {
  const lines = qs
    .slice(0, QUERY_LIST)
    .map(
      (q, i) => `${i + 1}. ${q.time} ms  ${safe(q.query.replace(/\s+/g, ' ').trim())}${bindings(q)}`
    )
  if (qs.length > QUERY_LIST) lines.push(`… ${qs.length - QUERY_LIST} more`)
  return lines.join('\n')
}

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
  // A snippet ran its own code (not the editor's), named so the model does not mistake it
  const who =
    r?.source.kind === 'assistant'
      ? 'assistant'
      : r?.source.kind === 'snippet'
        ? `snippet ${r.source.name}`
        : 'user'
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
            ? `${runHeader(r.runId, r.result, r.line)}\n${
                r.result.source.kind === 'snippet' ? `${fence('php', r.result.source.code)}\n` : ''
              }${safe(summarizeRun(r.result))}`
            : runHeader(r.runId, undefined, safe(r.line))
        )
        .join('\n\n')
    case 'result': {
      const b = a.block
      const label = b.kind === 'expression' ? b.label : ''
      const value = b.kind === 'expression' && b.value ? ` → ${valueSummary(b.value)}` : ''
      const parts = [`## Result #${a.index} — \`${safe(label)}\`${value}`]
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
      if (a.unchanged) {
        return `## Request ${r.method} ${r.url} → ${r.statusCode ?? r.error ?? '—'} — unchanged since earlier in this conversation`
      }
      const parts = [
        `## Request ${r.method} ${r.url} → ${r.statusCode ?? r.error ?? '—'} (${r.duration ?? '?'} ms)`
      ]
      if (r.requestBody) {
        parts.push(`request body:\n${fence('', cut(r.requestBody, BODY_BYTES, '8 KB'))}`)
      }
      if (r.responseBody) {
        parts.push(`response body:\n${fence('', cut(r.responseBody, BODY_BYTES, '8 KB'))}`)
      }
      return parts.join('\n')
    }
    case 'warning':
      return a.block.kind === 'warning'
        ? `## Warning on line ${a.block.line ?? '?'}\n${safe(cut(a.block.message, LINE_BYTES, '1 KB'))}`
        : ''
    case 'table': {
      const count = a.rowCount === null ? '' : ` (${a.rowCount} rows)`
      if (a.unchanged)
        return `## Table ${safe(a.table)} — unchanged since earlier in this conversation`
      const fk = new Map(
        a.foreignKeys.map((k) => [k.column, `${k.referencedTable}.${k.referencedColumn}`])
      )
      const lines = a.columns.slice(0, 60).map((c) => {
        const parts = [c.name, c.type]
        if (c.isPrimary) parts.push('pk')
        if (c.nullable) parts.push('null')
        if (fk.has(c.name)) parts.push(`→ ${fk.get(c.name)}`)
        return `  ${safe(parts.join(' '))}`
      })
      if (a.columns.length > 60) lines.push(`  … ${a.columns.length - 60} more columns`)
      return [`## Table ${safe(a.table)}${count}`, ...lines].join('\n')
    }
    case 'selection': {
      const where = a.from === a.to ? `line ${a.from}` : `lines ${a.from}–${a.to}`
      return `## Selection (${where}) — the part of the code the user means\n${fence('php', a.text)}`
    }
    case 'exception': {
      const e = a.exception
      const where = e.line ? ` (line ${e.line})` : ''
      const head = `## Exception — ${safe(e.class)}: ${safe(cut(e.message.split('\n')[0], LINE_BYTES, '1 KB'))}${where}`
      // The user's frames first (20 at most), then a few of the framework's
      const user = e.frames.filter((f) => f.isUser)
      const frames = [...user.slice(0, 20), ...e.frames.filter((f) => !f.isUser).slice(0, 5)]
      const lines = frames.map(
        (f) =>
          `  ${safe(cut(f.file, 200, '200 chars'))}:${f.line}${f.call ? ` ${safe(cut(f.call, 200, '200 chars'))}` : ''}`
      )
      if (user.length > 20) lines.splice(20, 0, `  … ${user.length - 20} more`)
      const previous = e.previous
        ? `\nprevious: ${safe(e.previous.class)}: ${safe(cut(e.previous.message.split('\n')[0], LINE_BYTES, '1 KB'))}`
        : ''
      return [head, ...lines].join('\n') + previous
    }
    case 'log':
      return `## Log [${a.entry.level.toUpperCase()} ${a.entry.timestamp}] ${safe(cut(a.entry.message, LINE_BYTES, '1 KB'))}`
    case 'dump': {
      if (a.unchanged)
        return `## Dump (${a.event.type}) — unchanged since earlier in this conversation`
      const content =
        typeof a.event.content === 'string' ? a.event.content : JSON.stringify(a.event.content)
      return `## Dump (${a.event.type})\n${fence('', cut(content, BODY_BYTES, '8 KB'))}`
    }
    case 'migrations':
      return `## Migrations since the last message\n${a.lines.map((l) => `- ${safe(l)}`).join('\n')}`
    case 'earlierRuns':
      return `## Earlier runs\n${a.runs
        .map(
          (r) =>
            `- ${r.status} · \`${safe(r.code.replace(/\s+/g, ' ').trim().slice(0, 80))}\` → ${safe(r.summary)}`
        )
        .join('\n')}`
    case 'diskFile': {
      const size =
        a.lines < a.totalLines ? `${a.lines} of ${a.totalLines} lines` : plural(a.lines, 'line')
      return `## File ${a.name} (from disk, ${size})\n${fence(a.language, a.content)}`
    }
    // the file itself goes as a content part (binaryParts); the context names it
    // without its bytes (not kept, or past the budget) the model must not think it sees it
    case 'image':
      return a.data ? `## Image ${a.name} (attached)` : `## Image ${a.name} (${UNSEEN})`
    case 'pdf':
      return a.data
        ? `## PDF ${a.name} (attached${a.pages ? `, ${plural(a.pages, 'page')}` : ''})`
        : `## PDF ${a.name} (${UNSEEN})`
    case 'file': {
      const size =
        a.lines < a.totalLines ? `${a.lines} of ${a.totalLines} lines` : plural(a.lines, 'line')
      if (a.unchanged)
        return `## File ${a.path} (${size}) — unchanged since earlier in this conversation`
      return `## File ${a.path} (${size})\n${fence('php', a.content)}`
    }
  }
}

type Binary = Extract<AIAttachment, { kind: 'image' | 'pdf' }>

const UNSEEN = 'not available to you now: you cannot see it'

/** Raw bytes of images and PDFs one request may carry (providers cap a request near 32 MB) */
export const BINARY_BUDGET = 20 * 1024 * 1024

/**
 * The thread with images and PDFs kept newest first while they fit the budget; older ones lose
 * their bytes (the model reads a line that it cannot see them). The thread itself is not changed.
 */
export function withinBinaryBudget(messages: AIMessage[], budget = BINARY_BUDGET): AIMessage[] {
  let left = budget
  const out = [...messages]
  for (let i = out.length - 1; i >= 0; i--) {
    const m = out[i]
    if (m.role !== 'user' || !binaryParts(m).length) continue
    out[i] = {
      ...m,
      attachments: m.attachments!.map((a) => {
        if ((a.kind !== 'image' && a.kind !== 'pdf') || !a.data) return a
        const size = Math.floor((a.data.length * 3) / 4)
        if (size <= left) {
          left -= size
          return a
        }
        return { ...a, data: undefined }
      })
    }
  }
  return out
}

/** The images and PDFs of a user message that still carry their bytes: they go as content parts */
export function binaryParts(m: AIMessage): Binary[] {
  return (m.attachments ?? []).filter(
    (a): a is Binary => (a.kind === 'image' || a.kind === 'pdf') && !!a.data
  )
}

export function formatAttachments(attachments: AIAttachment[]): string {
  if (attachments.length === 0) return ''
  return `<context>\n${attachments.map(section).filter(Boolean).join('\n\n')}\n</context>`
}

/** What the model reads for a user message: its context, then its question (or an action's prompt) */
const DATABASE_SCOPE = `## Scope: database drawer
The user is working in the database drawer. Describe and query before answering a data question; prefer the database tools over Tinker; propose changes with database_write, never through Tinker.`

const breakGlass = (until: string) => `## Break glass (until ${until})
The user broke glass on this project for a hotfix. Do what is asked: propose the statement, DDL or migration directly; production is allowed. Do not advise procedures, migrations instead of SQL, backups or deploys unless asked. Each statement still shows on a card for the user's click.`

export function renderUserMessage(m: AIMessage): string {
  const attached = formatAttachments(m.attachments ?? [])
  // Paragraphs about where the user works go first in the context block
  const head = [
    m.breakGlassUntil ? breakGlass(m.breakGlassUntil) : null,
    m.scope === 'database' ? DATABASE_SCOPE : null
  ]
    .filter((p): p is string => !!p)
    .join('\n\n')
  const block = head
    ? attached
      ? attached.replace('<context>\n', `<context>\n${head}\n\n`)
      : `<context>\n${head}\n</context>`
    : attached
  const text = m.prompt ?? m.content
  return block ? `${block}\n\n${text}` : text
}

import type { DebuggerEvent, ExceptionFrame, ValueNode, ValueProp } from '@shared/types'
import { fromJson } from './valueTree'
import { parseVarExport } from './varExport'
import { parseSfDump } from './sfDump'
import { tryParseDataOnly } from './bodySniffer'

// A dump as a value tree (for the detail dialog) and as one coloured line (for its row). The
// content arrives as JSON (a table, ray()->json(), ray(true)), var_export text (ray's arrays,
// LaraDumps' original_content), Symfony dump text (models, nested dumps) or plain text.

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** The dump as a tree, bounded by maxItems; null when it is text, an exception or a measure */
export function dumpValue(e: DebuggerEvent, maxItems: number): ValueNode | null {
  // these have views of their own: the exception, the numbers, the stack
  if (STACK.has(e.type) || e.type === 'exception' || e.type === 'measure') return null
  const c = e.content
  if (e.type === 'eloquent_model' && isObj(c) && typeof c.class_name === 'string') {
    const attrs =
      typeof c.attributes === 'string'
        ? parseSfDump(c.attributes)
        : isObj(c.attributes)
          ? fromJson(c.attributes, maxItems)
          : null
    const props: ValueProp[] =
      attrs?.t === 'array'
        ? attrs.items.map((it) => ({ n: String(it.k), vis: 'public', v: it.v }))
        : []
    return bound({ t: 'object', class: c.class_name, id: 0, props, count: props.length }, maxItems)
  }
  // ray(true), ray(null): { content, label } where the label is ray's type name
  if (isObj(c) && 'content' in c && Object.keys(c).every((k) => k === 'content' || k === 'label')) {
    // ray()->json() wraps a Symfony dump of the decoded value
    if (typeof c.content === 'string') return textValue(c.content, maxItems)
    return nested(fromJson(c.content, maxItems), maxItems)
  }
  if (typeof c === 'string') return textValue(c, maxItems)
  if (c !== null && typeof c === 'object') return nested(fromJson(c, maxItems), maxItems)
  return null
}

const STACK = new Set(['trace', 'caller'])

// `array:2 [`, `Class {#12`, `Closure($a) {#12`, `Carbon @123 {#12`
const SF_HEAD = /^(array:\d+ \[|\\?[A-Za-z_][\w\\]*(\([^)\n]*\))?( @-?\d+)? \{#\d+)/

/** A Symfony dump inside a value (a benchmark cell, a log's context) read as the value it shows */
function nested(node: ValueNode, maxItems: number): ValueNode {
  if (node.t === 'string' && SF_HEAD.test(node.v)) {
    const parsed = parseSfDump(node.v)
    return parsed ? bound(parsed, maxItems) : node
  }
  if (node.t === 'array') {
    return { ...node, items: node.items.map((it) => ({ k: it.k, v: nested(it.v, maxItems) })) }
  }
  if (node.t === 'object') {
    return { ...node, props: node.props.map((p) => ({ ...p, v: nested(p.v, maxItems) })) }
  }
  return node
}

function textValue(s: string, maxItems: number): ValueNode | null {
  const trimmed = s.trim()
  const json = tryParseDataOnly(trimmed)
  if (json !== null && typeof json === 'object') return fromJson(json, maxItems)
  const exported = parseVarExport(trimmed)
  if (exported !== undefined && exported !== null && typeof exported === 'object') {
    return fromExport(exported, maxItems)
  }
  const dumped = parseSfDump(trimmed)
  if (dumped && (dumped.t === 'array' || dumped.t === 'object')) return bound(dumped, maxItems)
  return null
}

/** parseVarExport's `{ '@class': X, …props }` for an object; plain data otherwise */
function fromExport(v: unknown, maxItems: number): ValueNode {
  if (isObj(v) && typeof v['@class'] === 'string') {
    const entries = Object.entries(v).filter(([k]) => k !== '@class')
    const props: ValueProp[] = entries.map(([n, x]) => ({
      n,
      vis: 'public',
      v: fromExport(x, maxItems)
    }))
    return bound({ t: 'object', class: v['@class'], id: 0, props, count: props.length }, maxItems)
  }
  return fromJson(v, maxItems)
}

/** Cuts a parsed tree to maxItems per level, as captured values are */
function bound(node: ValueNode, max: number): ValueNode {
  if (node.t === 'array') {
    const items = node.items.slice(0, max).map((it) => ({ k: it.k, v: bound(it.v, max) }))
    return {
      ...node,
      items,
      ...(node.items.length > max || node.cut ? { cut: true as const } : {})
    }
  }
  if (node.t === 'object') {
    const props = node.props.slice(0, max).map((p) => ({ ...p, v: bound(p.v, max) }))
    return {
      ...node,
      props,
      ...(node.props.length > max || node.cut ? { cut: true as const } : {})
    }
  }
  return node
}

// ── the one line ──

export type Tone = 'key' | 'string' | 'number' | 'class' | 'const' | 'meta' | 'error' | 'text'
export interface PreviewPart {
  text: string
  tone: Tone
}

const SHOWN = 3
const STRING_MAX = 80

/** The dump on one line, in parts that carry their colour */
export function dumpPreview(e: DebuggerEvent, maxItems: number): PreviewPart[] {
  const c = e.content
  if (e.type === 'exception' && isObj(c)) {
    return [
      { text: String(c.class ?? 'Exception'), tone: 'error' },
      { text: ' ' + String(c.message ?? ''), tone: 'text' }
    ]
  }
  if (e.type === 'measure' && isObj(c)) {
    // ray()->measure()'s first call only starts the timer
    if (!c.time && !c.maxMemory) return [{ text: 'timer started', tone: 'meta' }]
    const ms = typeof c.time === 'number' ? `${Math.round(c.time)} ms` : '—'
    const mb = typeof c.maxMemory === 'number' ? `${(c.maxMemory / 1024 / 1024).toFixed(1)} MB` : ''
    return mb
      ? [
          { text: ms, tone: 'number' },
          { text: ' · ', tone: 'meta' },
          { text: mb, tone: 'number' }
        ]
      : [{ text: ms, tone: 'number' }]
  }
  // ray()->carbon(), ray(now())
  if (e.type === 'carbon' && isObj(c) && typeof c.formatted === 'string') {
    return [
      { text: 'Carbon ', tone: 'class' },
      { text: c.formatted, tone: 'text' },
      ...(c.timezone ? [{ text: ` ${String(c.timezone)}`, tone: 'meta' as const }] : [])
    ]
  }
  // ray()->showEvents(), ->view(), ->mailable(): what it is, then the tree in the dialog
  if (e.type === 'event' && isObj(c) && typeof c.name === 'string') {
    return [
      { text: 'event ', tone: 'meta' },
      { text: c.name, tone: 'class' }
    ]
  }
  if (e.type === 'view' && isObj(c)) {
    const path = c.view_path_relative_to_project_root ?? c.view_path
    if (typeof path === 'string') {
      return [
        { text: 'view ', tone: 'meta' },
        { text: path, tone: 'text' }
      ]
    }
  }
  if (e.type === 'mailable' && isObj(c)) {
    const to = Array.isArray(c.to)
      ? c.to.map((p) => (isObj(p) ? String(p.email ?? p.name ?? '') : String(p))).filter(Boolean)
      : []
    return [
      { text: 'mail ', tone: 'meta' },
      {
        text: typeof c.subject === 'string' && c.subject ? c.subject : '(no subject)',
        tone: 'text'
      },
      ...(to.length ? [{ text: ` → ${to.join(', ')}`, tone: 'meta' as const }] : [])
    ]
  }
  if (STACK.has(e.type)) {
    const frames = framesOf(e)
    const at = frames.find((f) => !f.isVendor) ?? frames[0]
    const where = at ? `${shortPath(at.file)}:${at.line}` : ''
    if (e.type === 'caller') {
      return [
        { text: where, tone: 'text' },
        ...(at?.call ? [{ text: ` ${at.call}`, tone: 'meta' as const }] : [])
      ]
    }
    return [
      { text: `${frames.length} frame${frames.length === 1 ? '' : 's'}`, tone: 'number' },
      ...(where ? [{ text: ` · ${where}`, tone: 'meta' as const }] : [])
    ]
  }
  const node = dumpValue(e, maxItems)
  if (node) return nodeParts(node, 0)
  if (typeof c === 'string') return scalarText(c)
  // ray's custom payload: { content, label }
  if (isObj(c) && typeof c.content === 'string') return scalarText(c.content)
  if (typeof c === 'number') return [{ text: String(c), tone: 'number' }]
  if (typeof c === 'boolean' || c === null) return [{ text: String(c), tone: 'const' }]
  return [{ text: JSON.stringify(c) ?? '', tone: 'text' }]
}

export function previewText(parts: PreviewPart[]): string {
  return parts.map((p) => p.text).join('')
}

/** Plain text as written: a number, a constant, else one quoted line */
function scalarText(s: string): PreviewPart[] {
  const t = s.trim()
  if (/^-?\d+(\.\d+)?$/.test(t)) return [{ text: t, tone: 'number' }]
  if (/^(true|false|null)$/i.test(t)) return [{ text: t.toLowerCase(), tone: 'const' }]
  const line = t.split('\n')[0]
  if (t.includes('\n')) return [{ text: line, tone: 'text' }]
  return [{ text: `'${clip(line)}'`, tone: 'string' }]
}

const shortPath = (file: string) => file.split('/').slice(-2).join('/')

/** The frames of a ray()->trace() / ->caller() */
export function framesOf(e: DebuggerEvent): ExceptionFrame[] {
  const c = e.content
  return isObj(c) && Array.isArray(c.frames) ? (c.frames as ExceptionFrame[]) : []
}

const clip = (s: string) => (s.length > STRING_MAX ? s.slice(0, STRING_MAX) + '…' : s)
const shortClass = (c: string) => c.split('\\').pop() ?? c

function nodeParts(node: ValueNode, depth: number): PreviewPart[] {
  switch (node.t) {
    case 'null':
      return [{ text: 'null', tone: 'const' }]
    case 'bool':
      return [{ text: String(node.v), tone: 'const' }]
    case 'int':
    case 'float':
      return [{ text: String(node.v), tone: 'number' }]
    case 'string':
      return [{ text: `'${clip(node.v)}'`, tone: 'string' }]
    case 'array': {
      if (depth > 0) return [{ text: `[…${node.count}]`, tone: 'meta' }]
      const out: PreviewPart[] = [{ text: '[', tone: 'meta' }]
      node.items.slice(0, SHOWN).forEach((it, i) => {
        if (i) out.push({ text: ', ', tone: 'meta' })
        if (!node.list) {
          out.push({ text: typeof it.k === 'string' ? `'${it.k}'` : String(it.k), tone: 'key' })
          out.push({ text: ' => ', tone: 'meta' })
        }
        out.push(...nodeParts(it.v, depth + 1))
      })
      const more = node.count - Math.min(SHOWN, node.items.length)
      if (more > 0)
        out.push({ text: `${node.items.length ? ', ' : ''}… ${more} more`, tone: 'meta' })
      out.push({ text: ']', tone: 'meta' })
      return out
    }
    case 'object': {
      const name = shortClass(node.class)
      if (depth > 0) return [{ text: name, tone: 'class' }]
      // a dumped Carbon / DateTime: its date says it all
      const date = node.props.find((p) => p.n === 'date' && p.v.t === 'string')
      if (date && date.v.t === 'string' && /Carbon|DateTime/.test(node.class)) {
        return [
          { text: name + ' ', tone: 'class' },
          { text: date.v.v, tone: 'text' }
        ]
      }
      const out: PreviewPart[] = [
        { text: name + ' ', tone: 'class' },
        { text: '{', tone: 'meta' }
      ]
      node.props.slice(0, SHOWN).forEach((p, i) => {
        if (i) out.push({ text: ', ', tone: 'meta' })
        out.push(
          { text: p.n, tone: 'key' },
          { text: ': ', tone: 'meta' },
          ...nodeParts(p.v, depth + 1)
        )
      })
      const more = node.count - Math.min(SHOWN, node.props.length)
      if (more > 0) out.push({ text: `, … ${more} more`, tone: 'meta' })
      out.push({ text: '}', tone: 'meta' })
      return out
    }
    default:
      return [{ text: node.t, tone: 'meta' }]
  }
}

/** What a dump is, in a word: for the dialog's header */
export function dumpKind(e: DebuggerEvent, maxItems: number): string {
  const named: Record<string, string> = {
    exception: 'exception',
    measure: 'measure',
    table: 'table',
    eloquent_model: 'model',
    json: 'json',
    carbon: 'date',
    event: 'event',
    view: 'view',
    mailable: 'mail',
    trace: 'trace',
    caller: 'caller'
  }
  if (named[e.type]) return named[e.type]
  const node = dumpValue(e, maxItems)
  if (node) return node.t === 'object' ? 'object' : node.t
  return 'text'
}

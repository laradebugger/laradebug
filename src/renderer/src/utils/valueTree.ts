import type { ValueNode, ValueCaptureSettings } from '@shared/types'

/**
 * Pure helpers over the runner's value tree: which detail view fits a node,
 * rows for the table view, plain JSON, one-line summaries and the note for
 * a bound that cut the capture.
 */
export type DetailView = 'model' | 'table' | 'tree' | 'json' | 'php'

function items(node: ValueNode): ValueNode[] {
  if (node.t === 'array' && node.list) return node.items.map((e) => e.v)
  if (node.t === 'collection') return node.items.map((e) => e.v)
  return []
}

function keysOf(node: ValueNode): string[] | null {
  if (node.t === 'model') return node.attributes.map((a) => a.n)
  if (node.t === 'array' && !node.list) return node.items.map((e) => String(e.k))
  if (node.t === 'object') return node.props.filter((p) => p.vis === 'public').map((p) => p.n)
  return null
}

/** A list whose rows are all models, or all arrays/objects with the same keys. */
export function isRowList(node: ValueNode): boolean {
  const rows = items(node)
  if (rows.length === 0) return false
  if (rows.every((r) => r.t === 'model')) return true
  const first = keysOf(rows[0])
  if (!first) return false
  return rows.every((r) => {
    const k = keysOf(r)
    return k !== null && k.length === first.length && k.every((key, i) => key === first[i])
  })
}

export function defaultView(node: ValueNode): DetailView {
  if (node.t === 'model') return 'model'
  if (isRowList(node)) return 'table'
  return 'tree'
}

function shortClass(name: string): string {
  return name.slice(name.lastIndexOf('\\') + 1)
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

const count = (n: number): string => n.toLocaleString('en-US')

export function summary(node: ValueNode): string {
  switch (node.t) {
    case 'null':
      return 'null'
    case 'bool':
      return node.v ? 'true' : 'false'
    case 'int':
    case 'float':
      return String(node.v)
    case 'string':
      return node.cut ? `"${node.v.slice(0, 40)}…" (${formatBytes(node.len)})` : `"${node.v}"`
    case 'array':
      return `array (${count(node.count)})`
    case 'object':
      // id 0: rebuilt from text (a dump), PHP's object ids start at 1
      return node.id ? `${shortClass(node.class)} #${node.id}` : shortClass(node.class)
    case 'model':
      return `${shortClass(node.class)} #${node.key ? String(node.key.value) : node.id}`
    case 'collection':
      return `${shortClass(node.class)} (${count(node.count)})`
    case 'closure':
      return node.sig
    case 'enum':
      return `${shortClass(node.class)}::${node.case}`
    case 'date':
      return node.v
    case 'resource':
      return `resource (${node.kind})`
    case 'depth':
      return node.class
        ? `${shortClass(node.class)} (deeper than the limit)`
        : 'deeper than the limit'
    case 'ref':
      return `↩ #${node.id}`
  }
}

function cell(node: ValueNode): unknown {
  switch (node.t) {
    case 'null':
      return null
    case 'bool':
    case 'int':
    case 'float':
      return node.v
    case 'string':
      return node.v
    case 'date':
      return node.v
    case 'enum':
      return node.value ?? node.case
    default:
      return summary(node)
  }
}

/** Rows for the table view; columns are the union of keys in first-seen order. */
export function toRows(node: ValueNode): Record<string, unknown>[] {
  const rows = items(node)
  const columns: string[] = []
  const seen = new Set<string>()
  const entries = rows.map((row) => {
    const pairs: [string, ValueNode][] =
      row.t === 'model'
        ? row.attributes.map((a) => [a.n, a.v])
        : row.t === 'array'
          ? row.items.map((e) => [String(e.k), e.v])
          : row.t === 'object'
            ? row.props.filter((p) => p.vis === 'public').map((p) => [p.n, p.v])
            : [['value', row]]
    for (const [k] of pairs) {
      if (!seen.has(k)) {
        seen.add(k)
        columns.push(k)
      }
    }
    return pairs
  })
  return entries.map((pairs) => {
    const row: Record<string, unknown> = {}
    for (const c of columns) row[c] = undefined
    for (const [k, v] of pairs) row[k] = cell(v)
    return row
  })
}

/** Plain JSON, as json_encode would see the value: attributes, public props, ISO dates. */
export function toJson(node: ValueNode): unknown {
  switch (node.t) {
    case 'null':
      return null
    case 'bool':
    case 'int':
    case 'float':
      return node.v
    case 'string':
      return node.v
    case 'date':
      return node.v
    case 'enum':
      return node.value ?? node.case
    case 'array': {
      if (node.list) {
        const out: unknown[] = node.items.map((e) => toJson(e.v))
        if (node.cut) out.push(`… ${node.items.length} of ${node.count}`)
        return out
      }
      const out: Record<string, unknown> = {}
      for (const e of node.items) out[String(e.k)] = toJson(e.v)
      if (node.cut) out['…'] = `${node.items.length} of ${node.count}`
      return out
    }
    case 'collection': {
      const out: unknown[] = node.items.map((e) => toJson(e.v))
      if (node.cut) out.push(`… ${node.items.length} of ${node.count}`)
      return out
    }
    case 'object': {
      const out: Record<string, unknown> = {}
      for (const p of node.props) if (p.vis === 'public') out[p.n] = toJson(p.v)
      return out
    }
    case 'model': {
      const out: Record<string, unknown> = {}
      for (const a of node.attributes) out[a.n] = toJson(a.v)
      return out
    }
    default:
      return summary(node)
  }
}

/** JSON is the default inline view only for data that json_encode renders faithfully. */
export function autoJson(node: ValueNode): boolean {
  return node.t === 'array' || node.t === 'collection'
}

/** Parsed JSON (a response body) as a tree, bounded like a captured value. */
export function fromJson(v: unknown, maxItems: number): ValueNode {
  if (v === null) return { t: 'null' }
  if (typeof v === 'boolean') return { t: 'bool', v }
  if (typeof v === 'number') return Number.isInteger(v) ? { t: 'int', v } : { t: 'float', v }
  if (typeof v === 'string') return { t: 'string', v, len: v.length }
  if (Array.isArray(v)) {
    const node: ValueNode = {
      t: 'array',
      list: true,
      count: v.length,
      items: v.slice(0, maxItems).map((x, k) => ({ k, v: fromJson(x, maxItems) }))
    }
    if (v.length > maxItems) node.cut = true
    return node
  }
  const entries = Object.entries(v as Record<string, unknown>)
  const node: ValueNode = {
    t: 'array',
    list: false,
    count: entries.length,
    items: entries.slice(0, maxItems).map(([k, x]) => ({ k, v: fromJson(x, maxItems) }))
  }
  if (entries.length > maxItems) node.cut = true
  return node
}

/** The bound that cut the top-level node, for the detail footer. */
export function boundNote(node: ValueNode, limits: ValueCaptureSettings): string | null {
  if ((node.t === 'array' || node.t === 'collection' || node.t === 'object') && node.cut) {
    const kept = node.t === 'object' ? node.props.length : node.items.length
    const what = node.t === 'object' ? 'properties' : 'items'
    return `${count(kept)} of ${count(node.count)} ${what} captured`
  }
  if (node.t === 'string' && node.cut) {
    return `string cut at ${formatBytes(limits.maxString)} of ${formatBytes(node.len)}`
  }
  if ('budget' in node && node.budget) {
    return `tree folded past ${(limits.maxItems * 50).toLocaleString('en-US')} values`
  }
  return null
}

/** Whether a key or a scalar anywhere under `node` contains `query` (case-insensitive). */
export function nodeHasMatch(node: ValueNode, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return false
  const text = (s: string | number | boolean | null | undefined) =>
    String(s ?? '')
      .toLowerCase()
      .includes(q)
  const entries = (n: ValueNode): { key: string; v: ValueNode }[] =>
    n.t === 'array' || n.t === 'collection'
      ? n.items.map((e) => ({ key: String(e.k), v: e.v }))
      : n.t === 'object'
        ? n.props.map((p) => ({ key: p.n, v: p.v }))
        : n.t === 'model'
          ? n.attributes.map((p) => ({ key: p.n, v: p.v }))
          : []
  const walk = (n: ValueNode): boolean => {
    if (text(summary(n))) return true
    return entries(n).some((e) => text(e.key) || walk(e.v))
  }
  return walk(node)
}

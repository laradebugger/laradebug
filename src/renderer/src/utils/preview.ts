import type { ValueEntry, ValueNode, ValueProp } from '@shared/types'
import { escapeHtml } from './highlight'
import { summary } from './valueTree'

/**
 * The few lines a closed ledger row shows under its label: the value's first entries, one per
 * line, nested containers as one-line summaries, and how many entries the dump still holds.
 */
export type Tok = { text: string; cls?: 'key' | 'str' | 'num' | 'kw' | 'class' | 'muted' }
export type PreviewLine = Tok[]

export const PREVIEW_ENTRIES = 3
export const PREVIEW_STRING = 40
export const PREVIEW_TEXT_LINES = 4

/** A value on one line: scalars as they are, containers as their summary plus a bracket hint. */
function inline(node: ValueNode): Tok[] {
  switch (node.t) {
    case 'null':
      return [{ text: 'null', cls: 'kw' }]
    case 'bool':
      return [{ text: node.v ? 'true' : 'false', cls: 'kw' }]
    case 'int':
    case 'float':
      return [{ text: String(node.v), cls: 'num' }]
    case 'string': {
      const oneLine = node.v.split('\n')[0]
      const cut = node.cut || oneLine.length > PREVIEW_STRING || oneLine.length < node.v.length
      return [{ text: `"${cut ? oneLine.slice(0, PREVIEW_STRING) + '…' : oneLine}"`, cls: 'str' }]
    }
    case 'array':
    case 'collection':
      return node.count === 0
        ? [{ text: node.t === 'array' ? '[]' : `${summary(node)} []`, cls: 'class' }]
        : [{ text: `${summary(node)} […]`, cls: 'class' }]
    case 'object':
    case 'model':
      return [{ text: `${summary(node)} {…}`, cls: 'class' }]
    case 'enum':
    case 'date':
    case 'closure':
    case 'resource':
    case 'depth':
    case 'ref':
      return [{ text: summary(node), cls: 'class' }]
  }
}

const key = (k: string | number): Tok =>
  typeof k === 'number' ? { text: String(k), cls: 'muted' } : { text: `"${k}"`, cls: 'key' }

function entryLines(
  head: Tok[],
  entries: { lead: Tok[]; v: ValueNode }[],
  count: number,
  closer: string
): PreviewLine[] {
  const shown = entries.slice(0, PREVIEW_ENTRIES)
  const lines: PreviewLine[] = [head]
  shown.forEach(({ lead, v }, i) => {
    const last = i === shown.length - 1 && count <= shown.length
    lines.push([{ text: '  ' }, ...lead, ...inline(v), ...(last ? [] : [{ text: ',' }])])
  })
  if (count > shown.length) lines.push([{ text: `  … ${count - shown.length} more`, cls: 'muted' }])
  lines.push([{ text: closer }])
  return lines
}

const arrayEntries = (items: ValueEntry[]) =>
  items.map((e) => ({ lead: [key(e.k), { text: ' => ' }], v: e.v }))
const propEntries = (props: ValueProp[]) =>
  props.map((p) => ({ lead: [{ text: p.n, cls: 'key' as const }, { text: ': ' }], v: p.v }))

export function preview(node: ValueNode): PreviewLine[] {
  switch (node.t) {
    case 'array':
      if (node.count === 0) return [[{ text: '[]' }]]
      return entryLines(
        [{ text: `${summary(node)} [`, cls: 'class' }],
        arrayEntries(node.items),
        node.count,
        ']'
      )
    case 'collection':
      if (node.count === 0) return [[{ text: `${summary(node)} []`, cls: 'class' }]]
      return entryLines(
        [{ text: `${summary(node)} [`, cls: 'class' }],
        arrayEntries(node.items),
        node.count,
        ']'
      )
    case 'object':
      if (node.count === 0) return [[{ text: `${summary(node)} {}`, cls: 'class' }]]
      return entryLines(
        [{ text: `${summary(node)} {`, cls: 'class' }],
        propEntries(node.props),
        node.count,
        '}'
      )
    case 'model':
      if (node.attributes.length === 0) return [[{ text: `${summary(node)} {}`, cls: 'class' }]]
      return entryLines(
        [{ text: `${summary(node)} {`, cls: 'class' }],
        propEntries(node.attributes),
        node.attributes.length,
        '}'
      )
    default:
      return [inline(node)]
  }
}

/** The same for a block that has no tree: the first lines of its dump. */
export function previewText(dump: string): string[] {
  const lines = dump.trim().split('\n')
  if (lines.length <= PREVIEW_TEXT_LINES) return lines
  const more = lines.length - PREVIEW_TEXT_LINES
  return [...lines.slice(0, PREVIEW_TEXT_LINES), `… ${more} more line${more === 1 ? '' : 's'}`]
}

/** One block per line, so a long line is cut with an ellipsis instead of wrapping under its indent. */
export function previewHtml(lines: PreviewLine[]): string {
  return lines
    .map(
      (line) =>
        `<span class="pv-line">${line
          .map((t) =>
            t.cls ? `<span class="pv-${t.cls}">${escapeHtml(t.text)}</span>` : escapeHtml(t.text)
          )
          .join('')}</span>`
    )
    .join('')
}

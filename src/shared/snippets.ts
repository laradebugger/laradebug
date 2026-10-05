// The rules for snippet files, shared by main and the renderer. A field is ${n:default}, ${n} or $n
// with n a number; every other $ is plain PHP and is never touched. \$ before a digit is a literal $.
const FIELD = /(?<!\\)\$(?:\{(\d+)(?::((?:[^}\\]|\\.)*))?\}|(\d+))/g

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
}

export function isSlug(s: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/.test(s)
}

export function nameFromSlug(slug: string): string {
  const words = slug.replace(/-/g, ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** Without a leading `<?php` line (allowed in the file so an IDE highlights it) */
export function stripOpenTag(code: string): string {
  const m = /^\s*<\?php[^\S\n]*(?:\n|$)/.exec(code)
  return m ? code.slice(m[0].length).replace(/^(?:[^\S\n]*\n)+/, '') : code
}

export function firstLine(code: string): string {
  return (
    stripOpenTag(code)
      .split('\n')
      .map((l) => l.trim())
      .find(Boolean) ?? ''
  )
}

export function fieldCount(code: string): number {
  const ids = new Set<string>()
  for (const m of code.matchAll(FIELD)) ids.add(m[1] ?? m[3])
  return ids.size
}

export function nextFieldNumber(code: string): number {
  let max = 0
  for (const m of code.matchAll(FIELD)) max = Math.max(max, Number(m[1] ?? m[3]))
  return max + 1
}

/** The code as it runs when nobody fills the fields: each field becomes its default */
export function withDefaults(code: string): string {
  return code
    .replace(FIELD, (_all, _n: string, def?: string) => (def ?? '').replace(/\\(.)/g, '$1'))
    .replace(/\\\$(?=\d|\{\d)/g, '$')
}

/**
 * The code for Monaco's snippet insert: numbered fields as they are, everything else literal —
 * a $ (PHP variables, "${name}") and a backslash (App\Models) would otherwise be Monaco syntax
 */
export function toMonacoSnippet(code: string): string {
  const literal = (text: string): string =>
    text.replace(/\\\$|\\|\$/g, (t) => (t === '\\$' ? '\\$' : t === '\\' ? '\\\\' : '\\$'))
  let out = ''
  let last = 0
  for (const m of code.matchAll(FIELD)) {
    out += literal(code.slice(last, m.index)) + m[0]
    last = m.index! + m[0].length
  }
  return out + literal(code.slice(last))
}

/** Where each numbered field sits in the code, as offsets (for highlighting) */
export function fieldSpans(code: string): { start: number; end: number }[] {
  return [...code.matchAll(FIELD)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }))
}

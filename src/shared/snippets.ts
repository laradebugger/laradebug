// The rules for snippet files, shared by main and the renderer. A field is ${n:default} or ${n}
// with n a number, braced only: a bare $1 is plain PHP (preg_replace, "$10"). Inside a default
// only \} is an escape (a literal }); every other character, $ and \ included, is the default.
const FIELD = /(?<!\\)\$\{(\d+)(?::((?:[^}\\]|\\.)*))?\}/g
const defaultOf = (raw?: string): string => (raw ?? '').replace(/\\\}/g, '}')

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
  for (const m of code.matchAll(FIELD)) ids.add(m[1])
  return ids.size
}

export function nextFieldNumber(code: string): number {
  let max = 0
  for (const m of code.matchAll(FIELD)) max = Math.max(max, Number(m[1]))
  return max + 1
}

/** The code as it runs when nobody fills the fields: each field becomes its default */
export function withDefaults(code: string): string {
  return code.replace(FIELD, (_all, _n: string, def?: string) => defaultOf(def))
}

/**
 * The code for Monaco's snippet insert. Monaco reads $, \ and } as syntax, so everything is
 * escaped for it except the numbered fields themselves: PHP variables ($user, "${name}", "\$x")
 * and namespaces (App\Models) go in exactly as written, inside a default too.
 */
export function toMonacoSnippet(code: string): string {
  const literal = (text: string): string => text.replace(/[\\$]/g, (c) => `\\${c}`)
  let out = ''
  let last = 0
  for (const m of code.matchAll(FIELD)) {
    const def = m[2] === undefined ? '' : `:${defaultOf(m[2]).replace(/[\\$}]/g, (c) => `\\${c}`)}`
    out += literal(code.slice(last, m.index)) + `\${${m[1]}${def}}`
    last = m.index! + m[0].length
  }
  return out + literal(code.slice(last))
}

/** Where each numbered field sits in the code, as offsets (for highlighting) */
export function fieldSpans(code: string): { start: number; end: number }[] {
  return [...code.matchAll(FIELD)].map((m) => ({ start: m.index!, end: m.index! + m[0].length }))
}

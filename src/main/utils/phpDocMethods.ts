import type { MethodInfo } from '../../shared/types'

/**
 * A class's `@method` docblock lines as methods. Facades forward to their accessor through
 * __callStatic and the accessor often forwards on through __call (Http's Factory to
 * PendingRequest), so reflection never sees get(), post(), withToken(); Laravel lists them in
 * the facade's docblock for IDEs, and so do many other classes.
 */
export function parseDocMethods(doc: string): MethodInfo[] {
  const methods: MethodInfo[] = []
  for (const line of doc.split('\n')) {
    const at = line.indexOf('@method')
    if (at === -1) continue
    // the return type is whatever sits between the tag (and `static`) and `name(`
    const head = /@method\s+(static\s+)?(.*?)\b([A-Za-z_]\w*)\s*\(/.exec(line.slice(at))
    if (!head) continue
    const open = at + head.index + head[0].length - 1
    const close = matchingParen(line, open)
    if (close === -1) continue
    methods.push({
      name: head[3],
      isStatic: !!head[1],
      visibility: 'public',
      returnType: head[2].trim() || null,
      parameters: splitTopLevel(line.slice(open + 1, close))
        .map(parseParam)
        .filter(isParam)
    })
  }
  return methods
}

type Reflected = MethodInfo & { declaringClass?: string }

// What every facade inherits and nobody calls from Tinker; the testing helpers (fake, spy,
// shouldReceive, expects, partialMock, swap) stay
const FACADE_BASE = 'Illuminate\\Support\\Facades\\Facade'
const FACADE_PLUMBING = new Set([
  '__callStatic',
  'getFacadeRoot',
  'getFacadeApplication',
  'setFacadeApplication',
  'clearResolvedInstance',
  'clearResolvedInstances',
  'defaultAliases',
  'resolved',
  'isFake'
])

/** Reflected public methods plus the docblock's, without the Facade base plumbing, sorted */
export function mergeClassMethods(reflected: Reflected[], doc: string): MethodInfo[] {
  const byName = new Map<string, MethodInfo>()
  for (const { declaringClass, ...m } of reflected) {
    if (declaringClass === FACADE_BASE && FACADE_PLUMBING.has(m.name)) continue
    byName.set(m.name, m)
  }
  for (const m of parseDocMethods(doc)) if (!byName.has(m.name)) byName.set(m.name, m)
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name))
}

function matchingParen(s: string, open: number): number {
  let depth = 0
  let quote: string | null = null
  for (let i = open; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (c === quote && s[i - 1] !== '\\') quote = null
    } else if (c === "'" || c === '"') quote = c
    else if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return -1
}

/** Splits a parameter list on the commas outside brackets, generics and strings */
function splitTopLevel(s: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: string | null = null
  let start = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) {
      if (c === quote && s[i - 1] !== '\\') quote = null
    } else if (c === "'" || c === '"') quote = c
    else if ('([{<'.includes(c)) depth++
    // `=>` and `->` are not the end of a generic
    else if (')]}'.includes(c) || (c === '>' && s[i - 1] !== '=' && s[i - 1] !== '-')) depth--
    else if (c === ',' && depth === 0) {
      parts.push(s.slice(start, i))
      start = i + 1
    }
  }
  parts.push(s.slice(start))
  return parts.map((p) => p.trim()).filter(Boolean)
}

function parseParam(p: string): MethodInfo['parameters'][number] | null {
  const m = /^(.*?)\s*&?\s*(?:\.\.\.)?\$(\w+)\s*(=.*)?$/.exec(p)
  if (!m) return null
  return { name: m[2], type: m[1].replace(/[&\s]+$/, '').trim() || null, hasDefault: !!m[3] }
}

function isParam(
  p: MethodInfo['parameters'][number] | null
): p is MethodInfo['parameters'][number] {
  return p !== null
}

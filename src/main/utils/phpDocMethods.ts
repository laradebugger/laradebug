import type { ClassMembers, MethodInfo } from '../../shared/types'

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

// What every facade inherits: its plumbing, and the Mockery helpers for PHPUnit tests (spy,
// shouldReceive, expects, partialMock, swap) that do nothing useful in Tinker. A facade's own
// methods stay, Http::fake() among them.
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
  'isFake',
  'spy',
  'partialMock',
  'shouldReceive',
  'expects',
  'swap'
])

/**
 * Reflected public methods plus the docblock's, without the Facade base plumbing, sorted. A
 * model's `scopes` (scopeX methods, or Laravel 12's #[Scope]) are listed as they are called:
 * `Project::active()` for `scopeActive(Builder $query)`, static, without the builder.
 */
/** A docblock and the class or trait it belongs to */
export interface OwnedDoc {
  owner: string
  doc: string
  /** Short names in it as its file resolves them (Invoice → \\App\\Models\\Invoice), from main's PHP */
  names?: Record<string, string>
}

const NAME = /(?<![A-Za-z0-9_$\\])([A-Z][A-Za-z0-9_]*(?:\\[A-Za-z_][A-Za-z0-9_]*)*)/g

/** A type with its short class names replaced by the names the declaring file resolves them to */
export function withNames(
  type: string | null,
  names: Record<string, string> | undefined
): string | null {
  if (!type || !names) return type
  return type.replace(NAME, (name) => names[name] ?? name)
}

export function mergeClassMethods(
  reflected: MethodInfo[],
  docs: string | OwnedDoc[],
  scopes: MethodInfo[] = []
): MethodInfo[] {
  const byName = new Map<string, MethodInfo>()
  for (const s of scopes) {
    const name = s.name.replace(/^scope([A-Z])/, (_, c: string) => c.toLowerCase())
    if (byName.has(name)) continue
    byName.set(name, {
      name,
      parameters: s.parameters.slice(1),
      returnType: 'Illuminate\\Database\\Eloquent\\Builder',
      visibility: 'public',
      isStatic: true,
      declaringClass: s.declaringClass
    })
  }
  const scopeNames = new Set(scopes.map((s) => s.name))
  for (const m of reflected) {
    if (m.declaringClass === FACADE_BASE && FACADE_PLUMBING.has(m.name)) continue
    // PHP calls magic methods itself (__callStatic, __call, __get); nobody types them
    if (m.name.startsWith('__')) continue
    if (scopeNames.has(m.name) || byName.has(m.name)) continue
    byName.set(m.name, m)
  }
  const owned = typeof docs === 'string' ? [{ owner: undefined, doc: docs }] : docs
  for (const { owner, doc, names } of owned as OwnedDoc[]) {
    for (const parsed of parseDocMethods(doc)) {
      if (byName.has(parsed.name)) continue
      const m = {
        ...parsed,
        returnType: withNames(parsed.returnType, names),
        parameters: parsed.parameters.map((p) => ({ ...p, type: withNames(p.type, names) }))
      }
      byName.set(m.name, owner ? { ...m, declaringClass: owner } : m)
    }
  }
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

export interface DocProperty {
  name: string
  type: string | null
  readOnly: boolean
}

/** `@property` and `@property-read` lines (Carbon's $year, a model's columns); -write is set only */
export function parseDocProperties(doc: string): DocProperty[] {
  const found: DocProperty[] = []
  for (const line of doc.split('\n')) {
    const m = /@property(-read|-write)?\s+(?:([^\s$][^\s]*)\s+)?\$(\w+)/.exec(line)
    if (!m || m[1] === '-write') continue
    found.push({ name: m[3], type: m[2] ?? null, readOnly: m[1] === '-read' })
  }
  return found
}

/**
 * The return type to resolve a chain with: the docblock's when it says more (`$this` for a native
 * `static`, `Collection<int, TModel>` for `Collection`, `TValue|null` with no native type), the
 * native one when the docblock is conditional (`($tz is null ? … : …)`) or missing.
 */
export function pickReturnType(native: string | null, doc: string | null): string | null {
  if (doc && !doc.trimStart().startsWith('(')) return typeToken(doc.trim()) || native
  return native
}

/** The type at the start of a docblock value: up to the first space outside <…>, (…), {…} */
function typeToken(s: string): string {
  let depth = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if ('<({['.includes(c)) depth++
    else if ('>)}]'.includes(c)) depth--
    else if (/\s/.test(c) && depth <= 0) {
      // `Collection<int, T>` has its space inside the <>, `int | null` is rare: stop here
      return s.slice(0, i)
    }
  }
  return s
}

/** What the members script prints */
type RawMethod = MethodInfo & { docReturn?: string | null; names?: Record<string, string> }

export interface RawClassMembers {
  methods: RawMethod[]
  scopes: RawMethod[]
  docs: OwnedDoc[]
  properties: ClassMembers['properties']
  constants: ClassMembers['constants']
  ancestors?: string[]
}

export function mergeClassMembers(raw: RawClassMembers): ClassMembers {
  const withReturn = ({ docReturn, names, ...m }: RawMethod): MethodInfo => ({
    ...m,
    returnType: pickReturnType(m.returnType, withNames(docReturn ?? null, names))
  })
  const methods = mergeClassMethods(
    raw.methods.map(withReturn),
    raw.docs,
    raw.scopes.map(withReturn)
  )
  const properties = [...raw.properties]
  const seen = new Set(properties.map((p) => p.name))
  for (const { doc, names } of raw.docs) {
    for (const p of parseDocProperties(doc)) {
      if (seen.has(p.name)) continue
      seen.add(p.name)
      properties.push({ ...p, type: withNames(p.type, names), isStatic: false })
    }
  }
  return { methods, properties, constants: raw.constants, ancestors: raw.ancestors ?? [] }
}

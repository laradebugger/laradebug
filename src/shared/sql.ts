/**
 * What a piece of SQL is, for both processes: the SQL tab's read-only badge, the model's query
 * tool (reads only), the write tool (DML only, one statement). Comments and strings are
 * respected; nothing here parses SQL beyond the first keyword and the names after FROM/JOIN.
 */
export type StatementKind = 'read' | 'write' | 'ddl' | 'multi' | 'empty'

const READ = new Set(['select', 'show', 'describe', 'desc', 'explain', 'values'])
const WRITE = new Set(['insert', 'update', 'delete', 'replace', 'merge', 'upsert'])
const DDL = new Set(['create', 'alter', 'drop', 'truncate', 'rename', 'grant', 'revoke'])

/** The text with comments removed and strings kept; `;` outside strings becomes a statement cut */
function statements(sql: string): string[] {
  const out: string[] = []
  let cur = ''
  let i = 0
  const n = sql.length
  while (i < n) {
    const c = sql[i]
    const next = sql[i + 1]
    if (c === '-' && next === '-') {
      while (i < n && sql[i] !== '\n') i++
      continue
    }
    if (c === '#') {
      while (i < n && sql[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', i + 2)
      i = end === -1 ? n : end + 2
      cur += ' '
      continue
    }
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      let j = i + 1
      while (j < n) {
        if (sql[j] === '\\' && close === "'") {
          j += 2
          continue
        }
        if (sql[j] === close) {
          if (sql[j + 1] === close && close !== ']') {
            j += 2
            continue
          }
          break
        }
        j++
      }
      cur += sql.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (c === ';') {
      out.push(cur)
      cur = ''
      i++
      continue
    }
    cur += c
    i++
  }
  out.push(cur)
  return out.map((s) => s.trim()).filter(Boolean)
}

/** String contents replaced by spaces (quotes kept), so keywords inside strings are not seen */
function blankStrings(text: string): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const close = c === '[' ? ']' : c
      let j = i + 1
      while (j < text.length) {
        if (text[j] === '\\' && close === "'") {
          j += 2
          continue
        }
        if (text[j] === close) {
          if (text[j + 1] === close && close !== ']') {
            j += 2
            continue
          }
          break
        }
        j++
      }
      // identifiers in quotes stay readable for tablesIn; string literals are blanked
      out += c === "'" ? `'${' '.repeat(Math.max(0, j - i - 1))}'` : text.slice(i, j + 1)
      i = j + 1
      continue
    }
    out += c
    i++
  }
  return out
}

/** The keyword that says what a statement does: for WITH, the first verb at paren depth 0 after the CTE list */
function verbOf(statement: string): string {
  const lower = blankStrings(statement).toLowerCase()
  const first = /^\s*([a-z]+)/.exec(lower)?.[1] ?? ''
  if (first !== 'with') return first
  let depth = 0
  const word = /[a-z_]+/g
  let m: RegExpExecArray | null
  // walk characters for depth, words for keywords
  let pos = 0
  while ((m = word.exec(lower))) {
    for (; pos < m.index; pos++) {
      if (lower[pos] === '(') depth++
      else if (lower[pos] === ')') depth--
    }
    const w = m[0]
    if (depth === 0 && w !== 'with' && (READ.has(w) || WRITE.has(w) || DDL.has(w))) return w
  }
  return first
}

// Words that never belong in a read, wherever they appear (CTE bodies, EXPLAIN ANALYZE, comments)
const NEVER_IN_READ = new Set([
  ...WRITE,
  ...DDL,
  'into',
  'call',
  'exec',
  'execute',
  'copy',
  'lock',
  'attach',
  'detach',
  'vacuum',
  'reindex',
  'load',
  'handler'
])
// Functions with these names are harmless reads: `replace(name, 'a', 'b')`, MySQL's `insert(str, …)`
const FUNCTION_OK = new Set(['replace', 'insert'])
// PRAGMAs that only report
const READ_PRAGMAS = new Set([
  'table_info',
  'table_xinfo',
  'table_list',
  'index_list',
  'index_info',
  'index_xinfo',
  'foreign_key_list',
  'database_list',
  'collation_list',
  'function_list',
  'pragma_list',
  'compile_options',
  'integrity_check',
  'quick_check'
])

/**
 * String contents blanked under one quoting convention: `escapes` treats a backslash as an
 * escape (MySQL), without it a backslash is a plain character (Postgres, SQLite). Comments are
 * left in place on purpose — a dialect may not see them as comments.
 */
function blankStringsIn(text: string, escapes: boolean): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    const c = text[i]
    if (c === "'" || c === '"') {
      let j = i + 1
      while (j < text.length) {
        if (escapes && text[j] === '\\') {
          j += 2
          continue
        }
        if (text[j] === c) {
          if (text[j + 1] === c) {
            j += 2
            continue
          }
          break
        }
        j++
      }
      out +=
        c + ' '.repeat(Math.max(0, Math.min(j, text.length) - i - 1)) + (j < text.length ? c : '')
      i = j + 1
      continue
    }
    out += c
    i++
  }
  return out
}

/** A read is only a read if neither quoting convention reveals a second statement or a write word */
function looksLikeAWrite(sql: string): boolean {
  if (sql.includes('/*!')) return true // MySQL runs the inside of an executable comment
  for (const escapes of [true, false]) {
    const text = blankStringsIn(sql, escapes).toLowerCase()
    // a `;` with anything after it, comments included
    const semi = text.indexOf(';')
    if (
      semi !== -1 &&
      text
        .slice(semi + 1)
        .replace(/;/g, '')
        .trim() !== ''
    )
      return true
    const words = /[a-z_][a-z0-9_]*/g
    let m: RegExpExecArray | null
    while ((m = words.exec(text))) {
      const w = m[0]
      if (!NEVER_IN_READ.has(w)) continue
      if (FUNCTION_OK.has(w) && /^\s*\(/.test(text.slice(m.index + w.length))) continue
      // a word preceded by `.` is a column (`t.update`), quoted names are already blank
      if (text[m.index - 1] === '.') continue
      return true
    }
  }
  return false
}

function pragmaKind(body: string): StatementKind {
  const m = /^\s*pragma\s+(?:[a-z_][\w]*\.)?([a-z_][\w]*)\s*(\(\s*[\w"'`]*\s*\))?\s*$/i.exec(body)
  return m && READ_PRAGMAS.has(m[1].toLowerCase()) ? 'read' : 'ddl'
}

export function statementKind(sql: string): StatementKind {
  const parts = statements(sql)
  if (parts.length === 0) return 'empty'
  if (parts.length > 1) return 'multi'
  const body = parts[0]
  const verb = verbOf(body)
  if (verb === 'pragma') return pragmaKind(body)
  if (READ.has(verb)) {
    return looksLikeAWrite(sql) ? 'write' : 'read'
  }
  if (WRITE.has(verb)) return 'write'
  if (DDL.has(verb)) return 'ddl'
  return 'write' // unknown verbs are treated as writes: never run them as a read
}

/**
 * The verb of a write the assistant may propose: exactly one UPDATE, DELETE or INSERT statement,
 * no executable comments, not wrapped in a CTE. Anything else is null and never runs as a write.
 */
/** No executable comment, no comment of any kind, one statement — under both quoting conventions */
function oneStatement(sql: string): string | null {
  if (sql.includes('/*!')) return null
  // Under either quoting convention: no comment of any kind and no second statement — a dialect
  // may read a comment or a string end where another does not, and a write is never ambiguous
  for (const escapes of [true, false]) {
    const text = blankStringsIn(sql, escapes)
    if (/--|#|\/\*/.test(text)) return null
    const semi = text.indexOf(';')
    if (semi !== -1 && text.slice(semi + 1).trim() !== '') return null
  }
  const parts = statements(sql)
  return parts.length === 1 ? parts[0] : null
}

export function writeVerb(sql: string): 'update' | 'delete' | 'insert' | null {
  const one = oneStatement(sql)
  const first = one ? /^\s*([a-z]+)/i.exec(one)?.[1]?.toLowerCase() : undefined
  return first === 'update' || first === 'delete' || first === 'insert' ? first : null
}

// What break glass unlocks: schema changes. Not privileges (grant, revoke, users, roles) and not
// connection settings (pragma), which statementKind also calls DDL
const SCHEMA_VERBS = new Set(['create', 'alter', 'drop', 'truncate', 'rename'])
const NOT_SCHEMA = /^\s*(?:create|alter|drop)\s+(?:user|role|login|group)\b/i

/** One schema DDL statement (create, alter, drop, truncate, rename), checked like a write; its verb */
export function singleDdl(sql: string): string | null {
  const one = oneStatement(sql)
  if (!one || statementKind(one) !== 'ddl' || NOT_SCHEMA.test(one)) return null
  const verb = /^\s*([a-z]+)/i.exec(one)?.[1]?.toLowerCase() ?? null
  return verb && SCHEMA_VERBS.has(verb) ? verb : null
}

export const isWriteKind = (k: StatementKind): boolean => k === 'write'

const IDENT = /^(?:`([^`]+)`|"([^"]+)"|\[([^\]]+)\]|([a-zA-Z_][\w.]*))/

/** The tables a statement names after FROM, JOIN, UPDATE, INTO (subqueries skipped), once each, in order */
export function tablesIn(sql: string): string[] {
  const parts = statements(sql)
  const text = blankStrings(parts.join(' '))
  const out: string[] = []
  // DML, and the DDL migrate --pretend prints: alter/create/drop table, create index … on
  const re =
    /\b(?:from|join|update|into|(?:alter|create|drop)\s+table(?:\s+if\s+(?:not\s+)?exists)?|create\s+(?:unique\s+)?index\s+(?:if\s+not\s+exists\s+)?\S+\s+on)\b\s*/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const rest = text.slice(m.index + m[0].length)
    if (rest.startsWith('(')) continue
    const id = IDENT.exec(rest)
    if (!id) continue
    const name = id[1] ?? id[2] ?? id[3] ?? id[4]
    if (!name) continue
    const lower = name.toLowerCase()
    if (READ.has(lower) || WRITE.has(lower) || lower === 'dual') continue
    if (!out.includes(name)) out.push(name)
  }
  return out
}

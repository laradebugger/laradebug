import type { StagedWrite } from './types'

/**
 * The writes the grid can show as pending edits: `UPDATE t SET c = literal, … WHERE pk = v` or
 * `WHERE pk IN (v, …)`, and `DELETE FROM t WHERE pk …`. Anything else — an expression, a
 * function, a join, a subquery, another column in WHERE, OR, LIMIT — is not stageable and the
 * card offers Commit and Deny only.
 */
type Token =
  | { t: 'word'; v: string } // keyword or plain identifier
  | { t: 'ident'; v: string } // quoted identifier
  | { t: 'str'; v: string }
  | { t: 'num'; v: number }
  | { t: 'punct'; v: string }

function tokenize(sql: string): Token[] | null {
  const out: Token[] = []
  let i = 0
  while (i < sql.length) {
    const c = sql[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === "'") {
      let v = ''
      let j = i + 1
      for (; j < sql.length; j++) {
        if (sql[j] === '\\' && j + 1 < sql.length) {
          v += sql[++j]
          continue
        }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            v += "'"
            j++
            continue
          }
          break
        }
        v += sql[j]
      }
      if (j >= sql.length) return null
      out.push({ t: 'str', v })
      i = j + 1
      continue
    }
    if (c === '`' || c === '"' || c === '[') {
      const close = c === '[' ? ']' : c
      const end = sql.indexOf(close, i + 1)
      if (end === -1) return null
      out.push({ t: 'ident', v: sql.slice(i + 1, end) })
      i = end + 1
      continue
    }
    const num = /^-?\d+(?:\.\d+)?/.exec(sql.slice(i))
    if (num && (c !== '-' || out.length === 0 || out[out.length - 1].t === 'punct')) {
      out.push({ t: 'num', v: Number(num[0]) })
      i += num[0].length
      continue
    }
    const word = /^[A-Za-z_][\w]*/.exec(sql.slice(i))
    if (word) {
      out.push({ t: 'word', v: word[0] })
      i += word[0].length
      continue
    }
    if ('=,();'.includes(c)) {
      out.push({ t: 'punct', v: c })
      i++
      continue
    }
    return null // anything else (operators, dots, comments) is beyond the stageable shape
  }
  // one trailing semicolon is fine
  if (out.length && out[out.length - 1].t === 'punct' && out[out.length - 1].v === ';') out.pop()
  return out
}

const KEYWORDS = new Set([
  'update',
  'set',
  'where',
  'in',
  'delete',
  'from',
  'null',
  'true',
  'false'
])

export function parseStageable(sql: string, primaryKey: string | null): StagedWrite | null {
  if (!primaryKey) return null
  const tokens = tokenize(sql)
  if (!tokens) return null
  let p = 0
  const peek = () => tokens[p]
  const kw = (v: string) => {
    const t = tokens[p]
    if (t && t.t === 'word' && t.v.toLowerCase() === v) {
      p++
      return true
    }
    return false
  }
  const punct = (v: string) => {
    const t = tokens[p]
    if (t && t.t === 'punct' && t.v === v) {
      p++
      return true
    }
    return false
  }
  const name = (): string | null => {
    const t = tokens[p]
    if (!t) return null
    if (t.t === 'ident' || (t.t === 'word' && !KEYWORDS.has(t.v.toLowerCase()))) {
      p++
      return t.v
    }
    return null
  }
  const literal = (): { ok: boolean; v: string | number | boolean | null } => {
    const t = tokens[p]
    if (!t) return { ok: false, v: null }
    if (t.t === 'str' || t.t === 'num') {
      p++
      return { ok: true, v: t.v }
    }
    if (t.t === 'word') {
      const w = t.v.toLowerCase()
      if (w === 'null' || w === 'true' || w === 'false') {
        p++
        return { ok: true, v: w === 'null' ? null : w === 'true' }
      }
    }
    return { ok: false, v: null }
  }
  const key = (): string | number | null => {
    const l = literal()
    return l.ok && (typeof l.v === 'string' || typeof l.v === 'number') ? l.v : null
  }

  let kind: 'update' | 'delete'
  let table: string | null
  const set: StagedWrite['set'] = {}
  if (kw('update')) {
    kind = 'update'
    table = name()
    if (!table || !kw('set')) return null
    do {
      const column = name()
      if (!column || !punct('=')) return null
      const l = literal()
      if (!l.ok) return null
      set[column] = l.v
    } while (punct(','))
  } else if (kw('delete')) {
    kind = 'delete'
    if (!kw('from')) return null
    table = name()
    if (!table) return null
  } else {
    return null
  }

  if (!kw('where')) return null
  const keyColumn = name()
  if (!keyColumn || keyColumn.toLowerCase() !== primaryKey.toLowerCase()) return null
  const keys: (string | number)[] = []
  if (punct('=')) {
    const k = key()
    if (k === null) return null
    keys.push(k)
  } else if (kw('in')) {
    if (!punct('(')) return null
    do {
      const k = key()
      if (k === null) return null
      keys.push(k)
    } while (punct(','))
    if (!punct(')')) return null
  } else {
    return null
  }
  if (peek()) return null // OR, LIMIT, another statement: not stageable
  return { table, kind, keyColumn: primaryKey, keys, set }
}

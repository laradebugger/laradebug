/**
 * Puts a query's bindings back into its `?` placeholders, in order, so the SQL can be copied or
 * run as is. A `?` inside a quoted string or a comment is left alone. Strings are single-quoted
 * with quotes doubled — and backslashes doubled for MySQL, where they escape; null, booleans
 * (1/0) and numbers bare; anything else as a quoted string.
 */
export type SqlDialect = 'standard' | 'mysql'

export function inlineBindings(
  sql: string,
  bindings: unknown[],
  dialect: SqlDialect = 'standard'
): string {
  let out = ''
  let i = 0
  let next = 0
  while (i < sql.length) {
    const c = sql[i]
    if (c === "'" || c === '"' || c === '`') {
      const end = closingQuote(sql, i, c, dialect)
      out += sql.slice(i, end)
      i = end
      continue
    }
    if (c === '-' && sql[i + 1] === '-') {
      const end = sql.indexOf('\n', i)
      const stop = end === -1 ? sql.length : end
      out += sql.slice(i, stop)
      i = stop
      continue
    }
    if (c === '/' && sql[i + 1] === '*') {
      const end = sql.indexOf('*/', i + 2)
      const stop = end === -1 ? sql.length : end + 2
      out += sql.slice(i, stop)
      i = stop
      continue
    }
    if (c === '?' && next < bindings.length) {
      out += literal(bindings[next++], dialect)
      i++
      continue
    }
    out += c
    i++
  }
  return out
}

// A backslash escapes the next character in MySQL strings only; elsewhere a quote is doubled
function closingQuote(sql: string, from: number, quote: string, dialect: SqlDialect): number {
  let i = from + 1
  while (i < sql.length) {
    if (dialect === 'mysql' && sql[i] === '\\') {
      i += 2
      continue
    }
    if (sql[i] === quote) {
      if (sql[i + 1] === quote) {
        i += 2
        continue
      }
      return i + 1
    }
    i++
  }
  return sql.length
}

function literal(v: unknown, dialect: SqlDialect): string {
  if (v === null || v === undefined) return 'null'
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'null'
  if (typeof v === 'boolean') return v ? '1' : '0'
  const s = typeof v === 'string' ? v : v instanceof Date ? v.toISOString() : JSON.stringify(v)
  const escaped = dialect === 'mysql' ? s.replace(/\\/g, '\\\\') : s
  return `'${escaped.replace(/'/g, "''")}'`
}

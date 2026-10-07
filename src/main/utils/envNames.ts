/**
 * The variable names in a .env file, and nothing else: a value never leaves main. A quoted value
 * can span lines (a PEM key); its lines are skipped until the quote closes, so a line inside it
 * shaped like `NAME=` (base64 padding) is never read as a name.
 */
export function envNames(content: string): string[] {
  const names: string[] = []
  let open: '"' | "'" | null = null
  for (const line of content.split(/\r?\n/)) {
    if (open) {
      if (closes(line, open, 0) !== -1) open = null
      continue
    }
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line)
    if (!m) continue
    names.push(m[1])
    const value = m[2]
    const quote = value[0]
    if ((quote === '"' || quote === "'") && closes(value, quote, 1) === -1) open = quote
  }
  return names
}

/** Where `quote` closes in `s` from `from` (a double quote can be escaped); -1 when it does not */
function closes(s: string, quote: '"' | "'", from: number): number {
  for (let i = from; i < s.length; i++) {
    if (quote === '"' && s[i] === '\\') {
      i++
      continue
    }
    if (s[i] === quote) return i
  }
  return -1
}

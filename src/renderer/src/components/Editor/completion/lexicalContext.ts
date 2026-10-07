// Where the cursor is, lexically: code, a comment, or a string (and whether that string is the
// key argument of config(), route(), env(), DB::table()…). Read from the start of the code so a
// `//` inside a string or a quote inside a comment never misleads it.

export type KeyKind = 'config' | 'route' | 'env' | 'table'

export type LexicalContext =
  // `from`: code inside a double-quoted string ("{$user->", "$user->") starts there
  | { kind: 'code'; from?: number }
  | { kind: 'comment' }
  | { kind: 'string'; key: KeyKind | null; prefix: string }

// The call a string is the first argument of, as it ends right before the opening quote
const KEY_CALLS: { key: KeyKind; re: RegExp }[] = [
  {
    key: 'config',
    re: /(?:(?<![\w>$:\\])config|Config::(?:get|has|string|integer|float|boolean|array)|config\(\s*\)\s*->\s*(?:get|has))\s*\(\s*$/
  },
  {
    key: 'route',
    re: /(?:(?<![\w>$:\\])(?:route|to_route)|URL::route|Route::has|redirect\(\s*\)\s*->\s*route)\s*\(\s*$/
  },
  { key: 'env', re: /(?<![\w>$:\\])env\s*\(\s*$/ },
  {
    key: 'table',
    re: /(?:DB::table|Schema::(?:hasTable|table|create|drop|dropIfExists|hasColumn|getColumnListing))\s*\(\s*$/
  }
]

export function lexicalContext(text: string): LexicalContext {
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') {
      const end = text.indexOf('\n', i)
      if (end === -1) return { kind: 'comment' }
      i = end + 1
    } else if (c === '#' && next !== '[') {
      const end = text.indexOf('\n', i)
      if (end === -1) return { kind: 'comment' }
      i = end + 1
    } else if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end === -1) return { kind: 'comment' }
      i = end + 2
    } else if (c === "'" || c === '"') {
      const start = i
      i++
      while (i < n && text[i] !== c) {
        if (c === '"' && text[i] === '{' && text[i + 1] === '$') {
          // {$…}: code until its closing brace
          const close = closingBrace(text, i)
          if (close === -1) return { kind: 'code', from: i + 1 }
          i = close + 1
          continue
        }
        i += text[i] === '\\' ? 2 : 1
      }
      if (i >= n) {
        // "$user->name": PHP reads one property access without braces
        const simple = c === '"' ? /\$\w+->\w*$/.exec(text.slice(start)) : null
        if (simple && text[start + simple.index - 1] !== '\\')
          return { kind: 'code', from: start + simple.index }
        return stringAt(text, start)
      }
      i++
    } else if (c === '<' && text.startsWith('<<<', i)) {
      const head = /^<<<[ \t]*(['"]?)(\w+)\1\r?\n/.exec(text.slice(i))
      if (!head) {
        i += 3
        continue
      }
      // the closing marker: on its own line, optionally indented (PHP 7.3+)
      const close = new RegExp(`\\n[ \\t]*${head[2]}\\b`)
      const rest = text.slice(i + head[0].length - 1)
      const m = close.exec(rest)
      if (!m) return { kind: 'string', key: null, prefix: '' }
      i += head[0].length - 1 + m.index + m[0].length
    } else {
      i++
    }
  }
  return { kind: 'code' }
}

function stringAt(text: string, quoteAt: number): LexicalContext {
  const before = text.slice(0, quoteAt)
  const prefix = text.slice(quoteAt + 1)
  const hit = KEY_CALLS.find(({ re }) => re.test(before))
  return { kind: 'string', key: hit ? hit.key : null, prefix }
}

/** The `}` closing a `{$` interpolation at `open`, braces inside counted; -1 when still open */
function closingBrace(text: string, open: number): number {
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++
    else if (text[i] === '}' && --depth === 0) return i
  }
  return -1
}

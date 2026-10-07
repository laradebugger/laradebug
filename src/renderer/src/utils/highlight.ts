import type { OutputFormat } from '@shared/types'

/**
 * Escaping and colouring for the text the runner produced: PHP dumps, JSON and XML.
 * Every function escapes first; the spans use the palette classes the output panel has always used.
 */

export function detectBlockFormat(output: string): OutputFormat {
  const trimmed = output.trim()

  // Check for PHP dump format
  if (
    /^[A-Z][a-zA-Z\\]+\s*\{#\d+/.test(trimmed) ||
    /^array:\d+\s*\[/.test(trimmed) ||
    /^\^?\s*".*"$/.test(trimmed) ||
    /^#\d+\s+[A-Z]/.test(trimmed)
  ) {
    return 'php-dump'
  }

  // Check for JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // Not valid JSON
    }
  }

  // Check for XML/HTML
  if (trimmed.startsWith('<?xml') || /^<[a-zA-Z][^>]*>/.test(trimmed)) {
    return 'xml'
  }

  // Default to php-dump for dump() output
  return 'php-dump'
}

/** Pretty-prints a JSON string; anything else comes back as it was. */
export function beautifyJson(output: string): string {
  const trimmed = output.trim()

  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed)
      return JSON.stringify(parsed, null, 2)
    } catch {
      // Not valid JSON, return as-is
    }
  }

  return output
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** A Symfony VarDumper text dump, coloured. */
export function highlightDump(output: string): string {
  let result = escapeHtml(output)
  // Highlight class names (App\Models\User, Illuminate\...)
  result = result.replace(
    /([A-Z][a-zA-Z0-9]*(?:\\[A-Z][a-zA-Z0-9]*)+)/g,
    '<span class="theme-hl-class">$1</span>'
  )
  // Highlight object IDs like {#123
  result = result.replace(/(\{#\d+)/g, '<span class="theme-hl-meta">$1</span>')
  // Highlight property arrows
  result = result.replace(
    /(\+[a-zA-Z_][a-zA-Z0-9_]*:)/g,
    '<span class="theme-hl-keyword">$1</span>'
  )
  // Highlight array keys
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*=&gt;)/g,
    '<span class="theme-hl-key">$1</span><span class="theme-hl-meta">$2</span>'
  )
  // Highlight numeric indices
  result = result.replace(
    /^(\s*)(\d+)(\s*=&gt;)/gm,
    '$1<span class="theme-hl-meta">$2</span><span class="theme-hl-meta">$3</span>'
  )
  // Highlight string values (the arrow may already sit in its meta span; the spacing stays as it was)
  result = result.replace(
    /=&gt;((?:<\/span>)?\s*)(&quot;[^&]*&quot;)/g,
    '=&gt;$1<span class="theme-hl-string">$2</span>'
  )
  // Highlight array:N notation
  result = result.replace(/(array:\d+)/g, '<span class="theme-hl-link">$1</span>')
  // Highlight numbers after `:` or `=>` (not the count in array:N; the spacing stays as it was)
  result = result.replace(
    /(?<!array)(:\s*|=&gt;(?:<\/span>)?\s*)(-?\d+(?:\.\d+)?)\b/g,
    '$1<span class="theme-hl-number">$2</span>'
  )
  // Highlight null, true, false
  result = result.replace(/\b(null|true|false)\b/gi, '<span class="theme-hl-const">$1</span>')
  return result
}

export function highlightJson(output: string): string {
  let result = escapeHtml(output)

  // Values first — a key's span would otherwise sit between the colon and its value
  result = result.replace(/:\s*(&quot;[^&]*&quot;)/g, ': <span class="theme-hl-string">$1</span>')
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="theme-hl-number">$1</span>')
  result = result.replace(/:\s*(true|false|null)\b/gi, ': <span class="theme-hl-const">$1</span>')

  // Then the keys: a string followed by a colon
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*:)/g,
    '<span class="theme-hl-key">$1</span><span class="theme-hl-meta">$2</span>'
  )

  // Brackets
  result = result.replace(/([\[\]{}])/g, '<span class="theme-hl-meta">$1</span>')

  return result
}

export function highlightXml(output: string): string {
  let result = escapeHtml(output)

  // Highlight tags
  result = result.replace(
    /(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*)/g,
    '<span class="theme-hl-class">$1</span>'
  )

  // Highlight attributes (only on escaped attribute values, never on our own injected spans)
  result = result.replace(
    /(\s)([a-zA-Z][a-zA-Z0-9-]*)=(&quot;)/g,
    '$1<span class="theme-hl-keyword">$2</span>=$3'
  )

  // Highlight attribute values
  result = result.replace(/=(&quot;[^&]*&quot;)/g, '=<span class="theme-hl-string">$1</span>')

  // Highlight closing >
  result = result.replace(/(\/?&gt;)/g, '<span class="theme-hl-class">$1</span>')

  return result
}

/** The text of one block, escaped and coloured for the format it is in. */
/** One token of a var_export: a string (a key when `=>` follows), a class before `::__set_state`,
 * a constant, `array` before its `(`, the arrow, or a number (a key when `=>` follows). */
const VAR_EXPORT_TOKEN =
  /'(?:[^'\\]|\\.)*'|\\?[A-Za-z_][\w\\]*(?=::__set_state)|\b(?:true|false|NULL)\b|\barray\b(?=\s*\()|=&gt;|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g

/** PHP's `var_export` form (`Log::info($array)` writes it), coloured like the dump. */
export function highlightVarExport(output: string): string {
  return escapeHtml(output).replace(VAR_EXPORT_TOKEN, (token, offset: number, all: string) => {
    const isKey = /^\s*=&gt;/.test(all.slice(offset + token.length))
    if (token[0] === "'")
      return `<span class="${isKey ? 'theme-hl-key' : 'theme-hl-string'}">${token}</span>`
    if (token === '=&gt;') return `<span class="theme-hl-meta">${token}</span>`
    if (token === 'array') return `<span class="theme-hl-link">${token}</span>`
    if (token === 'true' || token === 'false' || token === 'NULL')
      return `<span class="theme-hl-const">${token}</span>`
    if (/^-?\d/.test(token))
      return `<span class="${isKey ? 'theme-hl-meta' : 'theme-hl-number'}">${token}</span>`
    return `<span class="theme-hl-class">${token}</span>`
  })
}

const VAR_EXPORT_SHAPE = /^\s*(?:array\s*\(|\\?[A-Za-z_][\w\\]*::__set_state\s*\()/

/** PHP text of unknown shape: a var_export, a VarDumper dump, or JSON — coloured accordingly. */
export function highlightPhp(text: string): string {
  if (VAR_EXPORT_SHAPE.test(text)) return highlightVarExport(text)
  return highlightBlock(text, detectBlockFormat(text))
}

export function highlightBlock(text: string, format: OutputFormat): string {
  switch (format) {
    case 'php-dump':
      return highlightDump(text)
    case 'json':
      return highlightJson(beautifyJson(text))
    case 'xml':
    case 'html':
      return highlightXml(text)
    default:
      return escapeHtml(text)
  }
}

/**
 * Wraps every match of `query` in `<mark>` inside the text of already highlighted HTML, leaving
 * the colour spans as they are. Matching happens on text nodes only, so a query never meets the
 * markup. Case-insensitive. An empty query returns the html untouched.
 */
export function markMatches(html: string, query: string): { html: string; count: number } {
  const q = query.trim()
  if (!q) return { html, count: 0 }
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  // A detached element: our own markup, nothing in it runs
  const root = document.createElement('div')
  root.innerHTML = html
  // Collect first, then mutate: splitting a text node while walking would skip its siblings
  const texts: Text[] = []
  const walk = (node: Node): void => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) texts.push(child as Text)
      else walk(child)
    }
  }
  walk(root)
  let count = 0
  for (const text of texts) {
    const value = text.data
    const matches = [...value.matchAll(re)]
    if (matches.length === 0) continue
    const frag = document.createDocumentFragment()
    let at = 0
    for (const m of matches) {
      const start = m.index ?? 0
      if (start > at) frag.appendChild(document.createTextNode(value.slice(at, start)))
      const mark = document.createElement('mark')
      mark.textContent = m[0]
      frag.appendChild(mark)
      at = start + m[0].length
      count++
    }
    if (at < value.length) frag.appendChild(document.createTextNode(value.slice(at)))
    text.replaceWith(frag)
  }
  return { html: root.innerHTML, count }
}

/** A text split into the parts that match `query` (case-insensitive) and the parts that do not. */
export function splitMatches(text: string, query: string): { text: string; hit: boolean }[] {
  const q = query.trim()
  if (!q) return [{ text, hit: false }]
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const parts: { text: string; hit: boolean }[] = []
  let at = 0
  for (const m of text.matchAll(re)) {
    const start = m.index ?? 0
    if (start > at) parts.push({ text: text.slice(at, start), hit: false })
    parts.push({ text: m[0], hit: true })
    at = start + m[0].length
  }
  if (at < text.length) parts.push({ text: text.slice(at), hit: false })
  return parts
}

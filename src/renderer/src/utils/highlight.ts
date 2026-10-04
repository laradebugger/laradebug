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
    '<span class="text-cyan-400">$1</span>'
  )
  // Highlight object IDs like {#123
  result = result.replace(/(\{#\d+)/g, '<span class="text-zinc-500">$1</span>')
  // Highlight property arrows
  result = result.replace(/(\+[a-zA-Z_][a-zA-Z0-9_]*:)/g, '<span class="text-purple-400">$1</span>')
  // Highlight array keys
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*=&gt;)/g,
    '<span class="text-amber-400">$1</span><span class="text-zinc-500">$2</span>'
  )
  // Highlight numeric indices
  result = result.replace(
    /^(\s*)(\d+)(\s*=&gt;)/gm,
    '$1<span class="text-zinc-500">$2</span><span class="text-zinc-500">$3</span>'
  )
  // Highlight string values
  result = result.replace(
    /=&gt;\s*(&quot;[^&]*&quot;)/g,
    '=&gt; <span class="text-emerald-400">$1</span>'
  )
  // Highlight numbers
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="text-orange-400">$1</span>')
  // Highlight null, true, false
  result = result.replace(/\b(null|true|false)\b/gi, '<span class="text-red-400">$1</span>')
  // Highlight array:N notation
  result = result.replace(/(array:\d+)/g, '<span class="text-blue-400">$1</span>')
  return result
}

export function highlightJson(output: string): string {
  let result = escapeHtml(output)

  // Values first — a key's span would otherwise sit between the colon and its value
  result = result.replace(/:\s*(&quot;[^&]*&quot;)/g, ': <span class="text-emerald-400">$1</span>')
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="text-amber-400">$1</span>')
  result = result.replace(/:\s*(true|false|null)\b/gi, ': <span class="text-red-400">$1</span>')

  // Then the keys: a string followed by a colon
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*:)/g,
    '<span class="text-orange-400">$1</span><span class="text-zinc-500">$2</span>'
  )

  // Brackets
  result = result.replace(/([\[\]{}])/g, '<span class="text-zinc-500">$1</span>')

  return result
}

export function highlightXml(output: string): string {
  let result = escapeHtml(output)

  // Highlight tags
  result = result.replace(
    /(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  // Highlight attributes (only on escaped attribute values, never on our own injected spans)
  result = result.replace(
    /(\s)([a-zA-Z][a-zA-Z0-9-]*)=(&quot;)/g,
    '$1<span class="text-purple-400">$2</span>=$3'
  )

  // Highlight attribute values
  result = result.replace(/=(&quot;[^&]*&quot;)/g, '=<span class="text-emerald-400">$1</span>')

  // Highlight closing >
  result = result.replace(/(\/?&gt;)/g, '<span class="text-cyan-400">$1</span>')

  return result
}

/** The text of one block, escaped and coloured for the format it is in. */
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

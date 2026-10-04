import type { HttpRequest } from '@shared/types'

/**
 * A captured request as something the user can run again: PHP for the editor
 * (visible, editable — never a hidden run) and a cURL line for a terminal.
 */
const DROPPED = new Set(['host', 'content-length'])

/** A single-quoted PHP string literal. */
export function phpString(s: string): string {
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`
}

function headers(request: HttpRequest): [string, string][] {
  return Object.entries(request.requestHeaders ?? {})
    .filter(([k]) => !DROPPED.has(k.toLowerCase()))
    .map(([k, v]) => [k, Array.isArray(v) ? (v as string[]).join(', ') : String(v)])
}

function contentType(request: HttpRequest): string {
  const entry = headers(request).find(([k]) => k.toLowerCase() === 'content-type')
  return entry?.[1] ?? 'application/json'
}

export function buildReplayCode(request: HttpRequest): string {
  const h = headers(request)
  let code = 'Illuminate\\Support\\Facades\\Http::'
  if (h.length > 0) {
    code +=
      'withHeaders([\n' +
      h.map(([k, v]) => `    ${phpString(k)} => ${phpString(v)},`).join('\n') +
      '\n])->'
  }
  if (request.requestBody) {
    code += `withBody(${phpString(request.requestBody)}, ${phpString(contentType(request))})->`
  }
  code += `send(${phpString(request.method)}, ${phpString(request.url)});`
  return code
}

export function buildCurl(request: HttpRequest): string {
  const parts = ['curl', '-X', request.method, shellQuote(request.url)]
  for (const [k, v] of headers(request)) parts.push('-H', shellQuote(`${k}: ${v}`))
  if (request.requestBody) parts.push('--data-raw', shellQuote(request.requestBody))
  return parts.join(' ')
}

export interface ExceptionFrame {
  file: string
  line: number
  call?: string
  snippet?: string[]
  isVendor: boolean
}

export interface NormalizedException {
  class: string
  message: string
  file?: string
  line?: number
  frames: ExceptionFrame[]
}

/** Pull scannable text out of a debugger event's (already-cleaned) content. */
function extractText(content: unknown): string | null {
  if (typeof content === 'string') return content
  if (content && typeof content === 'object') {
    const obj = content as Record<string, unknown>
    const parts: string[] = []
    if (typeof obj.value === 'string') parts.push(obj.value)
    if (typeof obj.context === 'string') parts.push(obj.context)
    if (parts.length) return parts.join('\n')
    try {
      return JSON.stringify(obj)
    } catch {
      return null
    }
  }
  return null
}

function unescapeDumpString(s: string): string {
  return s.replace(/\\"/g, '"').replace(/\\\\/g, '\\')
}

// Each stack frame in the cleaned dump begins with a `<path>:<line> {` header line.
function parseFrames(text: string): ExceptionFrame[] {
  const header = /^\s*(\/[^\s:][^:]*):(\d+)\s*\{\s*$/
  const frames: ExceptionFrame[] = []
  let current: ExceptionFrame | null = null
  let sawCall = false

  for (const raw of text.split('\n')) {
    const h = raw.match(header)
    if (h) {
      if (current) frames.push(current)
      current = { file: h[1], line: Number(h[2]), snippet: [], isVendor: h[1].includes('/vendor/') }
      sawCall = false
      continue
    }
    if (!current) continue
    const line = raw.trim()
    if (line === '') continue
    if (line.startsWith('›')) {
      const code = line.replace(/^›\s?/, '').trim()
      if (code) (current.snippet ??= []).push(code)
      continue
    }
    if (!sawCall && line !== '}' && !line.startsWith('arguments:')) {
      current.call = line.replace(/\s*…\s*$/, '').trim()
      sawCall = true
    }
  }
  if (current) frames.push(current)
  for (const f of frames) if (f.snippet && f.snippet.length === 0) delete f.snippet
  return frames
}

export function parseExceptionDump(content: unknown): NormalizedException | null {
  const text = extractText(content)
  if (!text) return null

  // A dumped throwable always shows a `#message: "…"` inside a `Class {#id …}` block.
  const messageMatch = text.match(/#message:\s*"((?:[^"\\]|\\.)*)"/)
  if (!messageMatch) return null

  const classMatch = text.match(/([A-Za-z_\\][\w\\]*)\s*\{#\d+/)
  if (!classMatch) return null

  const fileMatch = text.match(/#file:\s*"([^"]+)"/)
  const lineMatch = text.match(/#line:\s*(\d+)/)

  return {
    class: classMatch[1],
    message: unescapeDumpString(messageMatch[1]),
    file: fileMatch?.[1],
    line: lineMatch ? Number(lineMatch[1]) : undefined,
    frames: parseFrames(text)
  }
}

export function firstAppFrame(exc: NormalizedException): ExceptionFrame | undefined {
  return exc.frames.find((f) => !f.isVendor)
}

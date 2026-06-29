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
    frames: [] // populated in Task 2
  }
}

export function firstAppFrame(exc: NormalizedException): ExceptionFrame | undefined {
  return exc.frames.find((f) => !f.isVendor)
}

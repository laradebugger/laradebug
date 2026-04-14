export type SniffedFormat = 'json' | 'xml' | 'html' | 'text'

const OBJECT_REF_RE = /\{#\d+|^#\d+\s+[A-Z]|resource\(/m
const ANSI_RE = /\x1b\[[0-9;]*m/g

export function hasPhpObjectRefs(output: string): boolean {
  return OBJECT_REF_RE.test(output)
}

export function sniffBodyFormat(body: string): SniffedFormat {
  const trimmed = body.trim()
  if (!trimmed) return 'text'

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed === 'object' && parsed !== null) {
        return 'json'
      }
    } catch {
      // fall through
    }
  }

  if (trimmed.startsWith('<?xml')) return 'xml'

  if (/^<!DOCTYPE\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed)) {
    return 'html'
  }

  const tagMatch = trimmed.match(/^<([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/)
  if (tagMatch) {
    const tag = tagMatch[1]
    const closeRe = new RegExp(`</${tag}\\s*>\\s*$`, 'i')
    if (closeRe.test(trimmed)) {
      return /^(html|head|body|div|span|p|a|ul|ol|li|table|tr|td|th|section|article|header|footer|nav|main|form|input|button|img|br|hr)$/i.test(
        tag
      )
        ? 'html'
        : 'xml'
    }
  }

  return 'text'
}

function unwrapLaravelDumpString(output: string): string | null {
  const trimmed = output.trim().replace(/^\^\s*/, '')

  let match = trimmed.match(/^"""\s*\n?([\s\S]*?)\n?\s*"""$/)
  if (match) return match[1]

  match = trimmed.match(/^"([\s\S]*)"$/)
  if (match) {
    return match[1]
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, '\\')
      .replace(/\\n/g, '\n')
      .replace(/\\t/g, '\t')
      .replace(/\\r/g, '\r')
  }

  return null
}

class PhpDumpParser {
  pos = 0
  constructor(public input: string) {}

  private eof(): boolean {
    return this.pos >= this.input.length
  }

  private peek(offset = 0): string {
    return this.input[this.pos + offset] || ''
  }

  private starts(s: string): boolean {
    return this.input.substr(this.pos, s.length) === s
  }

  private skipWs(allowSeparators: boolean): void {
    while (!this.eof()) {
      const c = this.peek()
      if (
        c === ' ' ||
        c === '\t' ||
        c === '\n' ||
        c === '\r' ||
        c === '▼' ||
        c === '▶' ||
        c === '\u0020'
      ) {
        this.pos++
      } else if (allowSeparators && c === ',') {
        this.pos++
      } else {
        break
      }
    }
  }

  parseValue(): unknown {
    this.skipWs(false)
    if (this.eof()) throw new Error('EOF')

    if (this.peek() === '^') {
      this.pos++
      this.skipWs(false)
    }

    if (this.starts('array:')) {
      this.pos += 6
      while (!this.eof() && /\d/.test(this.peek())) this.pos++
      this.skipWs(false)
      return this.parseArray()
    }

    const c = this.peek()
    if (c === '[') return this.parseArray()
    if (c === '"' || c === "'") return this.parseString()
    if (this.starts('true')) {
      this.pos += 4
      return true
    }
    if (this.starts('false')) {
      this.pos += 5
      return false
    }
    if (this.starts('null')) {
      this.pos += 4
      return null
    }

    const numMatch = this.input.slice(this.pos).match(/^-?\d+(\.\d+)?/)
    if (numMatch) {
      this.pos += numMatch[0].length
      return parseFloat(numMatch[0])
    }

    throw new Error(`unexpected token at ${this.pos}: ${c}`)
  }

  private parseString(): string {
    const quote = this.input[this.pos++]
    let out = ''
    while (!this.eof()) {
      const c = this.input[this.pos]
      if (c === '\\') {
        this.pos++
        const esc = this.input[this.pos++]
        switch (esc) {
          case 'n':
            out += '\n'
            break
          case 't':
            out += '\t'
            break
          case 'r':
            out += '\r'
            break
          case '\\':
            out += '\\'
            break
          case '"':
            out += '"'
            break
          case "'":
            out += "'"
            break
          case '/':
            out += '/'
            break
          default:
            out += esc
        }
      } else if (c === quote) {
        this.pos++
        return out
      } else {
        out += c
        this.pos++
      }
    }
    return out
  }

  private parseArray(): unknown {
    if (this.peek() !== '[') throw new Error(`expected [ at ${this.pos}`)
    this.pos++
    this.skipWs(true)

    const entries: Array<{ key: unknown; value: unknown; hadArrow: boolean }> = []

    while (!this.eof() && this.peek() !== ']') {
      const first = this.parseValue()
      this.skipWs(false)

      if (this.starts('=>')) {
        this.pos += 2
        this.skipWs(false)
        const val = this.parseValue()
        entries.push({ key: first, value: val, hadArrow: true })
      } else {
        entries.push({ key: entries.length, value: first, hadArrow: false })
      }

      this.skipWs(true)
    }

    if (this.peek() === ']') this.pos++

    let isIndexed = true
    let expectedIndex = 0
    for (const e of entries) {
      if (typeof e.key === 'string') {
        isIndexed = false
        break
      }
      if (typeof e.key === 'number' && e.key !== expectedIndex) {
        isIndexed = false
        break
      }
      expectedIndex++
    }

    if (isIndexed) {
      return entries.map((e) => e.value)
    }
    const obj: Record<string, unknown> = {}
    for (const e of entries) {
      obj[String(e.key)] = e.value
    }
    return obj
  }
}

export function parsePhpDump(input: string): unknown {
  const cleaned = input.replace(ANSI_RE, '')
  const parser = new PhpDumpParser(cleaned)
  return parser.parseValue()
}

export function tryParsePhpArray(output: string): unknown {
  try {
    const result = parsePhpDump(output)
    if (typeof result === 'object' && result !== null) return result
    return null
  } catch {
    return null
  }
}

export function tryParseDataOnly(output: string): unknown | null {
  if (!output) return null
  const trimmed = output.trim()
  if (!trimmed) return null

  if (hasPhpObjectRefs(trimmed)) return null

  try {
    const direct = JSON.parse(trimmed)
    if (typeof direct === 'object' && direct !== null) return direct
  } catch {
    // not raw JSON
  }

  const unwrapped = unwrapLaravelDumpString(trimmed)
  if (unwrapped !== null) {
    try {
      const parsed = JSON.parse(unwrapped.trim())
      if (typeof parsed === 'object' && parsed !== null) return parsed
    } catch {
      // wrapped string wasn't JSON
    }
  }

  try {
    const parsed = parsePhpDump(trimmed)
    if (typeof parsed === 'object' && parsed !== null) return parsed
  } catch {
    // not a parseable dump
  }

  return null
}

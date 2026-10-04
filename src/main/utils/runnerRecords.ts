import type { HttpRequest, NormalizedException, ValueNode, RunOrigin } from '../../shared/types'

/** Separates a runner record from the program's own output. See laradebug-runner.php. */
export const RECORD_SEPARATOR = '\x1E'
const RECORD_PREFIX = 'LD '

export type RunnerRecord =
  | { type: 'start'; parser: string | null; mode?: 'all' | 'explicit' }
  | { type: 'block'; index: number; label: string; line: number; dump: string; value?: ValueNode }
  | { type: 'parseError'; message: string; line: number }
  | {
      type: 'warning'
      level: string
      message: string
      line: number
      file: string
      isUser: boolean
      origin: RunOrigin | null
    }
  | ({ type: 'exception' } & NormalizedException)
  | {
      type: 'query'
      query: string
      bindings: unknown[]
      time: number
      connection: string
      origin: RunOrigin | null
    }
  | { type: 'request'; request: HttpRequest }
  | { type: 'result'; data: unknown }
  | { type: 'notice'; message: string }
  | { type: 'end'; reason: 'ok' | 'exception' | 'exit' | 'fatal' | 'parseError' }

export type RunnerItem = { kind: 'text'; text: string } | { kind: 'record'; record: RunnerRecord }

/**
 * Splits runner stdout into text and records. Chunks can arrive in any size;
 * a record is only taken once its closing newline has arrived.
 */
export class RecordParser {
  readonly items: RunnerItem[] = []
  private buffer = ''

  push(chunk: string): void {
    this.buffer += chunk
    this.drain(false)
  }

  finish(): RunnerItem[] {
    this.drain(true)
    return this.items
  }

  private drain(final: boolean): void {
    while (this.buffer.length > 0) {
      const start = this.buffer.indexOf(RECORD_SEPARATOR)
      if (start === -1) {
        this.addText(this.buffer)
        this.buffer = ''
        return
      }
      if (start > 0) {
        this.addText(this.buffer.slice(0, start))
        this.buffer = this.buffer.slice(start)
        continue
      }
      const newline = this.buffer.indexOf('\n')
      if (newline === -1) {
        if (!final) return // wait for the rest of the record
        this.addText(this.buffer)
        this.buffer = ''
        return
      }
      const line = this.buffer.slice(1, newline)
      this.buffer = this.buffer.slice(newline + 1)
      const record = parseRecord(line)
      if (record) {
        this.items.push({ kind: 'record', record })
      } else {
        this.addText(`${RECORD_SEPARATOR}${line}\n`)
      }
    }
  }

  private addText(text: string): void {
    if (!text) return
    const last = this.items[this.items.length - 1]
    if (last && last.kind === 'text') {
      last.text += text
    } else {
      this.items.push({ kind: 'text', text })
    }
  }
}

function parseRecord(line: string): RunnerRecord | null {
  if (!line.startsWith(RECORD_PREFIX)) return null
  try {
    const parsed = JSON.parse(line.slice(RECORD_PREFIX.length))
    return parsed && typeof parsed === 'object' && typeof parsed.type === 'string'
      ? (parsed as RunnerRecord)
      : null
  } catch {
    return null
  }
}

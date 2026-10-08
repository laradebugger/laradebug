import { EventEmitter } from 'events'
import * as http from 'http'
import type { DebuggerPayload, DebuggerEvent } from '../../shared/types'
import { logger } from './LoggerService'

// Re-export types for backwards compatibility
export type { DebuggerPayload, DebuggerEvent } from '../../shared/types'

// LaraDumps payload format (different from Ray/Spatie)
interface LaraDumpsPayload {
  id: string
  type: string
  label?: unknown
  with_label?: { label?: string }
  ide_handle?: {
    real_path?: string
    line?: string
    class_name?: string
    project_path?: string
  }
  // Content fields - varies by type
  dump?: { dump: string; original_content?: unknown; variable_type?: string }
  queries?: unknown
  logs?: unknown
  table?: { values: unknown; header?: string[] }
  mailable?: unknown
  json?: { value: unknown }
  model?: unknown
  validate?: unknown
  http?: unknown
  color?: string
  [key: string]: unknown
}

export class DebuggerService extends EventEmitter {
  private servers: http.Server[] = []
  private activePorts: number[] = []
  private isListening = false
  private readonly RAY_PORT = 23517
  /** ray()->pause() locks: held until Continue (released) or Stop (stop_execution) */
  private locks = new Map<string, 'active' | 'continue' | 'stop'>()

  /** Continue (or Stop) a script waiting in ray()->pause() */
  releaseLock(name: string, stop: boolean): void {
    if (this.locks.get(name) === 'active') this.locks.set(name, stop ? 'stop' : 'continue')
  }
  private readonly LARADUMPS_PORT = 9191

  async startServer(port: number = this.RAY_PORT): Promise<{ success: boolean; error?: string }> {
    if (this.isListening) {
      return { success: true }
    }

    // Ports to listen on: the specified port (Ray) and LaraDumps port
    const ports = [port, this.LARADUMPS_PORT]

    const requestHandler = (req: http.IncomingMessage, res: http.ServerResponse) => {
      // Set CORS headers to allow requests from any origin
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

      // Handle preflight requests
      if (req.method === 'OPTIONS') {
        res.writeHead(200)
        res.end()
        return
      }

      // ray()->pause() asks every second whether its lock is still held
      const lockName =
        req.method === 'GET' ? /^\/locks\/([^/?]+)/.exec(req.url ?? '')?.[1] : undefined
      if (lockName) {
        const state = this.locks.get(decodeURIComponent(lockName))
        if (state && state !== 'active') this.locks.delete(decodeURIComponent(lockName))
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ active: state === 'active', stop_execution: state === 'stop' }))
        return
      }

      if (req.method === 'POST') {
        let body = ''

        req.on('data', (chunk) => {
          body += chunk.toString()
        })

        req.on('end', () => {
          try {
            logger.debug('Debugger received payload:', body.substring(0, 500))
            const payload = JSON.parse(body) as DebuggerPayload
            this.processDebuggerPayload(payload)

            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ success: true }))
          } catch (error) {
            logger.error('Failed to parse debugger payload:', error)
            logger.error('Raw body was:', body.substring(0, 1000))
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }))
          }
        })
      } else {
        res.writeHead(404)
        res.end('Not Found')
      }
    }

    // Start servers on all ports
    const startPromises = ports.map((p) => this.startServerOnPort(p, requestHandler))
    const results = await Promise.all(startPromises)

    // Check if at least the primary port started successfully
    const primaryResult = results[0]
    if (primaryResult.success) {
      this.isListening = true
      // Remember which ports are active; the Dumps panel's empty hint shows them
      this.activePorts = ports.filter((_, i) => results[i].success)
      logger.info(`Debugger server listening on ports: ${this.activePorts.join(', ')}`)
    }

    return primaryResult
  }

  private startServerOnPort(
    port: number,
    handler: http.RequestListener
  ): Promise<{ success: boolean; error?: string }> {
    return new Promise((resolve) => {
      const server = http.createServer(handler)

      server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          logger.warn(`Port ${port} is already in use, skipping`)
          resolve({ success: false, error: `Port ${port} is already in use` })
        } else {
          resolve({ success: false, error: err.message })
        }
      })

      server.listen(port, '127.0.0.1', () => {
        this.servers.push(server)
        logger.debug(`Started debugger server on port ${port}`)
        resolve({ success: true })
      })
    })
  }

  async stopServer(): Promise<{ success: boolean; error?: string }> {
    if (this.servers.length === 0 || !this.isListening) {
      return { success: true }
    }

    const closePromises = this.servers.map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
    )

    await Promise.all(closePromises)
    this.servers = []
    this.activePorts = []
    this.isListening = false
    logger.info('Debugger servers stopped')
    return { success: true }
  }

  isRunning(): boolean {
    return this.isListening
  }

  /** The ports the servers are listening on right now (Ray first, then LaraDumps). */
  ports(): number[] {
    return this.isListening ? [...this.activePorts] : []
  }

  private processDebuggerPayload(payload: DebuggerPayload | LaraDumpsPayload): void {
    // Check if this is a LaraDumps payload (has 'dump' at root level)
    // LaraDumps: no payloads array; a dump carries `dump`, a label only `with_label` / `ide_handle`
    if (
      !('payloads' in payload) &&
      ('dump' in payload || 'ide_handle' in payload || 'with_label' in payload)
    ) {
      this.processLaraDumpsPayload(payload as LaraDumpsPayload)
      return
    }

    // Standard Ray/Spatie payload format
    const rayPayload = payload as DebuggerPayload
    if (!rayPayload.payloads || !Array.isArray(rayPayload.payloads)) {
      logger.debug(
        'Debugger payload has no payloads array:',
        JSON.stringify(payload).substring(0, 500)
      )
      return
    }

    logger.debug(`Debugger processing ${rayPayload.payloads.length} payload items`)

    for (const item of rayPayload.payloads) {
      // commands to the Ray app's window, not dumps
      if (RAY_DROPPED.has(item.type)) continue
      if (item.type === 'create_lock' && typeof item.content.name === 'string') {
        this.locks.set(item.content.name, 'active')
      }
      const content = this.extractContent(item)
      // ray(new RuntimeException(…)) arrives as an object dump: read it as the exception it is
      const thrown =
        item.type === 'log' || item.type === 'custom' ? exceptionFromDump(content) : null
      const event: DebuggerEvent = {
        id: rayPayload.uuid || `debug_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        timestamp: new Date().toISOString(),
        type: thrown ? 'exception' : (RAY_TYPES[item.type] ?? item.type ?? 'log'),
        content: thrown ?? content,
        label: this.extractLabel(item),
        source: 'ray',
        // psysh evaluates the run's code: its line there is the line in the code (never moved)
        line: item.origin && isEvalFile(item.origin.file) ? item.origin.line_number : undefined,
        origin:
          item.origin && meaningfulOrigin(item.origin.file)
            ? {
                file: item.origin.file,
                line_number: item.origin.line_number,
                function_name: item.origin.function_name
              }
            : undefined
      }

      logger.debug(`Debugger emitting event: type=${event.type}, id=${event.id}`)
      this.emit('rayEvent', event)
    }
  }

  /**
   * Process LaraDumps payload format which is different from Ray
   */
  private processLaraDumpsPayload(payload: LaraDumpsPayload): void {
    logger.debug('Processing LaraDumps payload')

    if (laraDumpsDropped(payload)) return

    // ds()->label('x') sends the label as its own payload with the dump's id; the store folds it
    const label =
      (typeof payload.label === 'string' && payload.label) || payload.with_label?.label || undefined
    const isLabel = payload.type === 'label'
    const where = meaningfulOrigin(payload.ide_handle?.real_path) ? payload.ide_handle : undefined
    const event: DebuggerEvent = {
      id: payload.id || `debug_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: new Date().toISOString(),
      type: LARADUMPS_TYPES[payload.type] ?? (payload.type || 'dump'),
      content: isLabel ? label : this.extractLaraDumpsContent(payload),
      label,
      source: 'laradumps',
      // the runner hands LaraDumps the frame of the code run here (see installLaraDumpsFrame)
      line:
        isEvalFile(payload.ide_handle?.real_path) && payload.ide_handle?.line
          ? parseInt(payload.ide_handle.line, 10)
          : undefined,
      origin: where
        ? {
            file: where.real_path,
            line_number: where.line ? parseInt(where.line, 10) : undefined,
            function_name: where.class_name
          }
        : undefined
    }

    logger.debug(`Debugger emitting LaraDumps event: type=${event.type}, id=${event.id}`)
    this.emit('rayEvent', event)
  }

  /**
   * Extract content from LaraDumps payload based on type
   */
  private extractLaraDumpsContent(payload: LaraDumpsPayload): unknown {
    const { type } = payload

    // Map of type to content extractor
    const extractors: Record<string, () => unknown> = {
      // original_content is var_export text (clean, indented) except for objects, which it loses
      // (`(object) array(`): those, and anything without it, come from the Symfony dump
      dump: () =>
        payload.dump?.variable_type !== 'object' &&
        typeof payload.dump?.original_content === 'string' &&
        payload.dump.original_content !== ''
          ? payload.dump.original_content
          : this.parseVarDumperHtml(payload.dump?.dump ?? payload.dump?.original_content),
      // the same shape as ray's eloquent_model
      model: () => {
        const m = payload.model as { className?: string; attributes?: unknown } | undefined
        return m && { class_name: m.className, attributes: this.parseVarDumperHtml(m.attributes) }
      },
      json: () => decodeJson((payload.json as { string?: unknown } | undefined)?.string),
      time_track: () => this.timer(payload),
      table_v2: () =>
        this.parseVarDumperHtml((payload.table_v2 as { values?: unknown } | undefined)?.values),
      clear: () => null,
      queries: () => payload.queries,
      logs: () => payload.logs,
      table: () => payload.table?.values ?? payload.table,
      mailable: () => payload.mailable,
      validate: () => payload.validate,
      http: () => payload.http,
      // ds()->color('red'): { color: { color: 'red', original_content: 'red' } }
      color: () =>
        typeof payload.color === 'object' && payload.color !== null
          ? (payload.color as { color?: string }).color
          : payload.color
    }

    // Use extractor if available, otherwise return the payload property matching the type
    const extractor = extractors[type]
    if (extractor) {
      const content = extractor()
      if (content !== undefined) return content
    }

    // Fallback: try to get content from a property matching the type name
    if (type in payload && payload[type] !== undefined) {
      return this.parseVarDumperHtml(payload[type])
    }

    // Last resort: return the whole payload
    return payload
  }

  // ds()->time('t') … ds()->stopTime('t'): the stop carries its own clock, not the elapsed time
  private timers = new Map<string, number>()
  private timer(payload: LaraDumpsPayload): { name: string; time: number; maxMemory?: number } {
    const t = (payload.time_track ?? {}) as {
      time?: number
      end_time?: number
      original_content?: string
    }
    const name = String(t.original_content ?? payload.with_label?.label ?? '')
    const at = typeof t.time === 'number' ? t.time : 0
    if (t.end_time === undefined) {
      this.timers.set(name, at)
      return { name, time: 0, maxMemory: 0 }
    }
    const start = this.timers.get(name)
    this.timers.delete(name)
    return { name, time: start === undefined ? NaN : (at - start) * 1000 }
  }

  private extractContent(item: DebuggerPayload['payloads'][0]): unknown {
    const content = item.content

    // Check if clipboard_data is available in meta - it contains clean text
    const meta = content.meta as Array<{ clipboard_data?: string }> | undefined
    if (meta && Array.isArray(meta) && meta.length > 0 && meta[0]?.clipboard_data) {
      return meta[0].clipboard_data
    }

    // Handle different debugger payload types
    switch (item.type) {
      case 'separator':
        return ''
      case 'new_screen':
        return typeof content.name === 'string' ? content.name : ''
      case 'clear_all':
      case 'remove':
        return null
      case 'create_lock':
        return String(content.name ?? '')
      case 'notify':
        return String(content.value ?? '')
      case 'json_string':
        return decodeJson(content.value)
      case 'caller':
        return { frames: [toFrame(content.frame)] }
      case 'trace':
        return { frames: Array.isArray(content.frames) ? content.frames.map(toFrame) : [] }
      // ray()->text / html / xml / markdown / image / file: HTML for the Ray app's window
      case 'custom':
        if (typeof content.content === 'string' && !content.content.includes('sf-dump')) {
          return { content: htmlToText(content.content), label: content.label }
        }
        return this.parseVarDumperHtml(content.value ?? content.values ?? content)
      case 'log':
        return this.parseVarDumperHtml(content.value ?? content.values ?? content)
      case 'dump':
        return this.parseVarDumperHtml(content.dump ?? content)
      case 'table':
        return cellsToText(content.values ?? content)
      case 'json':
        return content.value ?? content
      case 'exception':
        return {
          class: content.class,
          message: content.message,
          trace: content.trace
        }
      case 'measure':
        return {
          name: content.name,
          time: content.total_time,
          maxMemory: content.max_memory_usage_during_total_time
        }
      case 'color':
        return content.color ?? content
      case 'label':
        return content.label ?? content
      case 'query':
        return {
          sql: content.sql,
          bindings: content.bindings,
          time: content.time
        }
      default:
        return this.parseVarDumperHtml(content)
    }
  }

  /**
   * Parse Symfony VarDumper HTML output and extract the meaningful content.
   * The HTML contains <script>, <style>, and <pre class=sf-dump> tags.
   * We extract the text content from the <pre> tag.
   */
  private parseVarDumperHtml(value: unknown): unknown {
    // Handle arrays - debugger sometimes sends content as an array
    if (Array.isArray(value)) {
      // LaraDumps sends a dump as [html, its sf-dump id]
      if (
        value.length === 2 &&
        typeof value[0] === 'string' &&
        value[0].includes('sf-dump') &&
        /^\d+$/.test(String(value[1]))
      ) {
        return this.parseVarDumperHtml(value[0])
      }
      if (value.length === 1) {
        return this.parseVarDumperHtml(value[0])
      }
      return value.map((v) => this.parseVarDumperHtml(v))
    }

    // Recurse into plain objects so sf-dump HTML nested in a property (e.g. an
    // exception payload's `context` field) is cleaned too, not just bare strings.
    // Without this, objects fall through untouched and render as a raw escaped blob.
    if (value !== null && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
        out[key] = this.parseVarDumperHtml(val)
      }
      return out
    }

    if (typeof value !== 'string') {
      return value
    }

    // Check if this looks like Symfony VarDumper HTML output
    if (!value.includes('sf-dump') && !value.includes('Sfdump')) {
      // Not VarDumper HTML - check if it's any HTML at all
      if (value.includes('<') && value.includes('>')) {
        // Strip any HTML tags and return plain text
        let stripped = value
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<[^>]+>/g, '')
        stripped = this.decodeHtmlEntities(stripped)
        return stripped.trim() || value
      }
      return value
    }

    try {
      // Extract content from <pre class=sf-dump ...>...</pre>
      const preMatch = value.match(/<pre\s+class=sf-dump[^>]*>([\s\S]*?)<\/pre>/i)
      if (preMatch && preMatch[1]) {
        let extracted = preMatch[1]

        // Preserve line breaks between adjacent spans. sf-dump separates dump
        // lines with a newline (+ indent) between a closing and opening span;
        // collapsing that whitespace would merge two lines (e.g. "23" + "trace").
        extracted = extracted.replace(/<\/span>[^\S\n]*\n\s*<span/g, '</span>\n<span')

        // Replace <samp> tags (used for array/object content indentation)
        extracted = extracted.replace(/<samp[^>]*>/gi, '\n')
        extracted = extracted.replace(/<\/samp>/gi, '')

        // Remove all remaining HTML tags
        extracted = extracted.replace(/<[^>]+>/g, '')

        // Decode HTML entities
        extracted = this.decodeHtmlEntities(extracted)

        // Clean up whitespace - normalize multiple spaces/newlines
        extracted = extracted.replace(/\n\s*\n/g, '\n')
        extracted = extracted.trim()

        return extracted
      }

      // Fallback: try to strip all HTML and return plain text
      let stripped = value
        .replace(/<script[\s\S]*?<\/script>/gi, '')
        .replace(/<style[\s\S]*?<\/style>/gi, '')
        .replace(/<[^>]+>/g, '')

      stripped = this.decodeHtmlEntities(stripped)
      return stripped.trim() || value
    } catch {
      return value
    }
  }

  /**
   * Decode common HTML entities
   */
  private decodeHtmlEntities(str: string): string {
    return (
      str
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"')
        .replace(/&nbsp;/g, ' ')
        // Numeric entities (decimal and hex) — sf-dump uses these for things like
        // … (&#8230;) and › (&#8250;) in stack traces.
        .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
        .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    )
  }

  private extractLabel(item: DebuggerPayload['payloads'][0]): string | undefined {
    const content = item.content
    if (content.label && typeof content.label === 'string') {
      // ray labels some values by their type; that is not the user's label
      if (item.type !== 'label' && RAY_TYPE_LABELS.has(content.label)) return undefined
      return content.label
    }
    return undefined
  }
}

const RAY_TYPE_LABELS = new Set(['Boolean', 'Null', 'Table', 'Array', 'Integer', 'Float', 'String'])

/**
 * The app's own run: psysh evals the runner and the runner evals the code, so the frame says
 * `eval()'d code` twice (as the runner's own frame() reads it). Once is a plain Tinker or another
 * eval, whose line is not a line of the code in the editor.
 */
function isEvalFile(file: string | undefined): boolean {
  return !!file && file.split("eval()'d code").length - 1 >= 2
}

/** `RuntimeException#1 ( [*:message] => '…' …)`: an exception passed to ray() as a value */
function exceptionFromDump(content: unknown): { class: string; message: string } | null {
  if (typeof content !== 'string') return null
  const head = /^\\?([A-Za-z_][\w\\]*(?:Exception|Error))#\d+\s*\(/.exec(content)
  if (!head) return null
  const message = /\[\*:message\] => '((?:[^'\\]|\\.)*)'/.exec(content)
  // a Throwable has a file and a line; an ImportError DTO does not
  if (!message || !/\[\*:file\] =>/.test(content) || !/\[\*:line\] =>/.test(content)) return null
  return { class: head[1], message: message[1].replace(/\\'/g, "'") }
}

/** Commands to the Ray app's window (hide it, size a dump, confetti): nothing to list */
const RAY_DROPPED = new Set([
  'hide',
  'confetti',
  'size',
  'expand',
  'screen_color',
  'show_app',
  'hide_app'
])
/** Kinds both packages share go under one name */
const RAY_TYPES: Record<string, string> = {
  new_screen: 'separator',
  json_string: 'json',
  create_lock: 'pause'
}
const LARADUMPS_TYPES: Record<string, string> = {
  model: 'eloquent_model',
  time_track: 'measure',
  table_v2: 'table',
  clear: 'clear_all'
}

/** ds()->toScreen() and empty context / JSON checks: commands, or nothing to show */
function laraDumpsDropped(p: { type: string; [k: string]: unknown }): boolean {
  if (p.type === 'screen') return true
  const body = p[p.type]
  const empty =
    body === undefined ||
    (Array.isArray(body) && body.length === 0) ||
    (p.type === 'context' &&
      Array.isArray((body as { context?: unknown }).context) &&
      (body as { context: unknown[] }).context.length === 0)
  return (p.type === 'context' || p.type === 'json_validate') && empty
}

/** An origin worth showing: not a terminal Tinker's single eval, not a frame inside vendor/ */
function meaningfulOrigin(file: string | undefined): boolean {
  if (!file) return false
  // the run's own code is shown by its line; a single eval is a terminal Tinker
  if (file.includes("eval()'d code")) return false
  return !file.includes('/vendor/')
}

function decodeJson(value: unknown): unknown {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

interface RayFrame {
  file_name?: string
  line_number?: number
  class?: string | null
  method?: string | null
  vendor_frame?: boolean
}
function toFrame(f: unknown): {
  file: string
  line: number
  call: string
  isVendor: boolean
  isUser?: boolean
} {
  const r = (f ?? {}) as RayFrame
  return {
    file: String(r.file_name ?? ''),
    line: Number(r.line_number ?? 0),
    call: r.class ? `${r.class}::${r.method ?? ''}` : String(r.method ?? ''),
    // the code run here sits under psysh's vendor/ path, but it is the user's
    isVendor: !!r.vendor_frame && !isEvalFile(r.file_name),
    ...(isEvalFile(r.file_name) ? { isUser: true } : {})
  }
}

const ENTITIES: Record<string, string> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  nbsp: ' ',
  apos: "'"
}
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
      return Number.isFinite(n) ? String.fromCodePoint(n) : m
    }
    return ENTITIES[e.toLowerCase()] ?? m
  })
}

/** HTML meant for the Ray app's window as the text it shows; an image is its URL */
function htmlToText(html: string): string {
  const img = /^\s*<img\b[^>]*\bsrc="([^"]*)"[^>]*>\s*$/i.exec(html)
  if (img) return decodeEntities(img[1])
  const text = html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
  return decodeEntities(text).trim()
}

/** Ray's env and cache tables wrap a cell in markup; a cell that is not markup stays as written */
function cellsToText(values: unknown): unknown {
  if (Array.isArray(values)) return values.map(cellsToText)
  if (values !== null && typeof values === 'object') {
    return Object.fromEntries(
      Object.entries(values as Record<string, unknown>).map(([k, v]) => [k, cellsToText(v)])
    )
  }
  if (typeof values === 'string' && /^\s*<[a-z][^>]*>[\s\S]*<\/[a-z]+>\s*$/i.test(values)) {
    return htmlToText(values)
  }
  return values
}

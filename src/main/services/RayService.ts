import { EventEmitter } from 'events'
import * as http from 'http'

export interface RayPayload {
  uuid: string
  payloads: Array<{
    type: string
    content: Record<string, unknown>
    origin?: {
      function_name?: string
      file?: string
      line_number?: number
      hostname?: string
    }
  }>
  meta?: {
    php_version?: string
    ray_package_version?: string
  }
}

export interface RayEvent {
  id: string
  timestamp: string
  type: string
  content: unknown
  label?: string
  origin?: {
    file?: string
    line_number?: number
    function_name?: string
  }
}

export class RayService extends EventEmitter {
  private server: http.Server | null = null
  private isListening = false
  private readonly DEFAULT_PORT = 23517

  async startServer(port: number = this.DEFAULT_PORT): Promise<{ success: boolean; error?: string }> {
    if (this.isListening) {
      return { success: true }
    }

    return new Promise((resolve) => {
      this.server = http.createServer((req, res) => {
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

        if (req.method === 'POST') {
          let body = ''

          req.on('data', (chunk) => {
            body += chunk.toString()
          })

          req.on('end', () => {
            try {
              const payload = JSON.parse(body) as RayPayload
              this.processRayPayload(payload)

              res.writeHead(200, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ success: true }))
            } catch (error) {
              console.error('Failed to parse Ray payload:', error)
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ success: false, error: 'Invalid JSON' }))
            }
          })
        } else {
          res.writeHead(404)
          res.end('Not Found')
        }
      })

      this.server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          resolve({ success: false, error: `Port ${port} is already in use` })
        } else {
          resolve({ success: false, error: err.message })
        }
      })

      this.server.listen(port, '127.0.0.1', () => {
        this.isListening = true
        console.log(`Ray server listening on port ${port}`)
        resolve({ success: true })
      })
    })
  }

  async stopServer(): Promise<{ success: boolean; error?: string }> {
    if (!this.server || !this.isListening) {
      return { success: true }
    }

    return new Promise((resolve) => {
      this.server!.close((err) => {
        this.isListening = false
        this.server = null

        if (err) {
          resolve({ success: false, error: err.message })
        } else {
          console.log('Ray server stopped')
          resolve({ success: true })
        }
      })
    })
  }

  isRunning(): boolean {
    return this.isListening
  }

  private processRayPayload(payload: RayPayload): void {
    if (!payload.payloads || !Array.isArray(payload.payloads)) {
      return
    }

    for (const item of payload.payloads) {
      const event: RayEvent = {
        id: payload.uuid || `ray_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
        timestamp: new Date().toISOString(),
        type: item.type || 'log',
        content: this.extractContent(item),
        label: this.extractLabel(item),
        origin: item.origin
          ? {
              file: item.origin.file,
              line_number: item.origin.line_number,
              function_name: item.origin.function_name
            }
          : undefined
      }

      this.emit('rayEvent', event)
    }
  }

  private extractContent(item: RayPayload['payloads'][0]): unknown {
    const content = item.content

    // Check if clipboard_data is available in meta - it contains clean text
    const meta = content.meta as Array<{ clipboard_data?: string }> | undefined
    if (meta && Array.isArray(meta) && meta.length > 0 && meta[0]?.clipboard_data) {
      return meta[0].clipboard_data
    }

    // Handle different Ray payload types
    switch (item.type) {
      case 'log':
      case 'custom':
        return this.parseVarDumperHtml(content.value ?? content.values ?? content)
      case 'dump':
        return this.parseVarDumperHtml(content.dump ?? content)
      case 'table':
        return content.values ?? content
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
      case 'caller':
        return content
      case 'trace':
        return content.frames ?? content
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
    // Handle arrays - Ray sometimes sends content as an array
    if (Array.isArray(value)) {
      if (value.length === 1) {
        return this.parseVarDumperHtml(value[0])
      }
      return value.map(v => this.parseVarDumperHtml(v))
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

        // Remove HTML tags but preserve structure with newlines
        // Replace closing tags that indicate new lines with newlines
        extracted = extracted.replace(/<\/span>\s*<span/g, '</span><span')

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
    return str
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#039;/g, "'")
      .replace(/&nbsp;/g, ' ')
  }

  private extractLabel(item: RayPayload['payloads'][0]): string | undefined {
    const content = item.content
    if (content.label && typeof content.label === 'string') {
      return content.label
    }
    return undefined
  }
}

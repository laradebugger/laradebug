import { EventEmitter } from 'events'
import { spawn, ChildProcess } from 'child_process'
import { logger } from './LoggerService'
import { resolvePhpPath } from '../utils/phpResolver'
import { buildSshArgs } from '../utils/tinkerCommand'
import { validateSshSettings } from '../utils/validateDockerSettings'
import type { SshSettings } from '../../shared/types'

export interface PailLogEntry {
  id: string
  timestamp: string
  level: 'debug' | 'info' | 'notice' | 'warning' | 'error' | 'critical' | 'alert' | 'emergency'
  message: string
  context?: Record<string, unknown>
  raw: string
}

export class PailService extends EventEmitter {
  private processes: Map<string, ChildProcess> = new Map()
  private lineBuffers: Map<string, string[]> = new Map() // Buffer for multi-line boxed output

  /**
   * Strip ANSI escape codes from text
   */
  private stripAnsi(text: string): string {
    // eslint-disable-next-line no-control-regex
    return text.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '')
  }

  /**
   * Classify common Pail/SSH failures into a friendly, actionable message.
   * Returns null when the text contains no recognized fatal error, so normal
   * output (and unrelated stderr noise) flows through untouched.
   */
  private classifyPailError(text: string, isSsh: boolean): string | null {
    // Pail package not installed
    if (text.includes('not defined') || text.includes('Command "pail"')) {
      return 'Laravel Pail is not installed. Run: composer require laravel/pail --dev'
    }

    const lower = text.toLowerCase()

    // Permission denied writing the pail temp file (storage/pail/<hash>.pail)
    if (
      lower.includes('os error 13') ||
      (lower.includes('permission denied') &&
        (lower.includes('storage/pail') ||
          lower.includes('storage\\pail') ||
          lower.includes('.pail') ||
          lower.includes('failed to open stream')))
    ) {
      return "Pail can't write to storage/pail on the server (permission denied). Make it writable, e.g. `chmod -R ug+rwX storage/pail`, and ensure it's owned by the deploy/SSH user."
    }

    // storage/pail directory missing
    if (
      (lower.includes('no such file or directory') || lower.includes('os error 2')) &&
      (lower.includes('storage/pail') || lower.includes('.pail'))
    ) {
      return 'The storage/pail directory is missing on the server. Create it writable by the deploy/SSH user: `mkdir -p storage/pail && chmod -R ug+rwX storage/pail`.'
    }

    if (isSsh) {
      if (
        lower.includes('permission denied (publickey') ||
        lower.includes('permission denied (password')
      ) {
        return 'SSH authentication failed (permission denied). Check the username, SSH key, and that your key is authorized on the server.'
      }
      if (lower.includes('host key verification failed')) {
        return 'SSH host key verification failed. The server host key may have changed — update your known_hosts entry.'
      }
      if (lower.includes('could not resolve hostname')) {
        return "Could not resolve the SSH host. Check the host name in this project's SSH settings."
      }
      if (
        lower.includes('connection timed out') ||
        lower.includes('operation timed out') ||
        lower.includes('connection refused')
      ) {
        return 'SSH connection failed (timed out / refused). Check the host, port, and that the server is reachable.'
      }
    }

    return null
  }

  async start(
    projectPath: string,
    sshSettings?: SshSettings
  ): Promise<{ success: boolean; error?: string }> {
    // Stop any existing process for this project
    if (this.processes.has(projectPath)) {
      await this.stop(projectPath)
    }

    return new Promise((resolve) => {
      try {
        let proc: ChildProcess

        if (sshSettings) {
          // SSH remote: run pail over SSH
          validateSshSettings(sshSettings)
          const remotePath = sshSettings.remotePath
          const phpPath = sshSettings.remotePhpPath || 'php'
          // Use -tt on SSH to force PTY allocation. This makes the remote side
          // think it has a terminal, so stdout is line-buffered (not fully buffered).
          // Without this, pail output sits in a pipe buffer and never arrives.
          const pailCmd = `TERM=dumb NO_COLOR=1 FORCE_COLOR=0 ${phpPath} artisan pail --timeout=0`
          const remoteCmd = `cd ${remotePath} && ${pailCmd}`

          const args = buildSshArgs(sshSettings)
          // Replace -T (no PTY) with -tt (force PTY) for line-buffered streaming
          const tIdx = args.indexOf('-T')
          if (tIdx !== -1) {
            args[tIdx] = '-tt'
          }
          args.push(remoteCmd)

          logger.info(`[PailService] SSH pail command: ssh ${args.join(' ')}`)

          proc = spawn('ssh', args, {
            stdio: ['pipe', 'pipe', 'pipe']
          })
        } else {
          // Local: spawn pail directly
          proc = spawn(resolvePhpPath(), ['artisan', 'pail', '--timeout=0'], {
            cwd: projectPath,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: {
              ...process.env,
              FORCE_COLOR: '0', // Disable colors for easier parsing
              NO_COLOR: '1', // Standard way to disable colors
              TERM: 'dumb' // Pretend we're a dumb terminal
            }
          })
        }

        let started = false
        let buffer = ''
        this.lineBuffers.set(projectPath, [])

        proc.stdout?.on('data', (data: Buffer) => {
          const raw = data.toString()
          // Strip ANSI escape codes and carriage returns (from PTY -tt)
          const text = this.stripAnsi(raw).replace(/\r/g, '')

          logger.debug(`[PailService] stdout (${raw.length} bytes):`, JSON.stringify(raw.substring(0, 300)))

          // With -tt, the remote command's stderr merges into stdout — classify
          // fatal errors (pail not installed, permission denied on storage/pail, ...)
          const stdoutErr = this.classifyPailError(text, !!sshSettings)
          if (stdoutErr) {
            if (!started) {
              started = true
              resolve({ success: false, error: stdoutErr })
            } else {
              this.emit('pail-error', projectPath, stdoutErr)
              void this.stop(projectPath)
            }
            return
          }

          buffer += text

          // Process complete lines
          const lines = buffer.split('\n')
          buffer = lines.pop() || '' // Keep incomplete line in buffer

          for (const line of lines) {
            const entry = this.processLine(projectPath, line)
            if (entry) {
              logger.debug(`[PailService] Parsed log entry: ${entry.level} - ${entry.message}`)
              this.emit('log', projectPath, entry)
            }
          }

          // Mark as started on first output
          if (!started) {
            started = true
            resolve({ success: true })
          }
        })

        proc.stderr?.on('data', (data: Buffer) => {
          const text = data.toString()

          // Filter SSH stderr noise
          if (
            sshSettings &&
            (text.includes('Warning: Permanently added') ||
              text.includes('Connection to') ||
              text.includes('Authenticated to'))
          ) {
            return
          }

          logger.debug('[PailService] stderr:', text)

          // Classify common errors (SSH auth/host-key/DNS/timeout, permission denied, ...)
          const stderrErr = this.classifyPailError(text, !!sshSettings)
          if (stderrErr) {
            if (!started) {
              started = true
              resolve({ success: false, error: stderrErr })
            } else {
              this.emit('pail-error', projectPath, stderrErr)
              void this.stop(projectPath)
            }
          }
        })

        proc.on('error', (err) => {
          logger.error('[PailService] Process error:', err)
          if (!started) {
            started = true
            resolve({ success: false, error: err.message })
          }
        })

        proc.on('close', (code) => {
          logger.debug(`[PailService] Process closed with code ${code}`)
          this.processes.delete(projectPath)
          this.emit('stopped', projectPath)

          if (!started) {
            started = true
            resolve({ success: false, error: `Pail process exited with code ${code}` })
          }
        })

        this.processes.set(projectPath, proc)

        // Local: resolve quickly since the process starts instantly.
        // SSH: wait for actual stdout to confirm pail is connected and tailing,
        // with a safety timeout so we don't hang if SSH is slow.
        setTimeout(() => {
          if (!started) {
            started = true
            resolve({ success: true })
          }
        }, sshSettings ? 15000 : 200)
      } catch (err) {
        resolve({ success: false, error: err instanceof Error ? err.message : String(err) })
      }
    })
  }

  async stop(projectPath: string): Promise<{ success: boolean }> {
    const proc = this.processes.get(projectPath)
    if (!proc) {
      return { success: true }
    }

    return new Promise((resolve) => {
      let resolved = false

      const cleanup = () => {
        if (!resolved) {
          resolved = true
          this.processes.delete(projectPath)
          resolve({ success: true })
        }
      }

      proc.once('close', cleanup)

      // Try graceful shutdown first
      try {
        proc.kill('SIGTERM')
      } catch {
        // Process might already be dead
        cleanup()
        return
      }

      // Force kill after 500ms if still running
      setTimeout(() => {
        if (this.processes.has(projectPath)) {
          try {
            proc.kill('SIGKILL')
          } catch {
            // Ignore
          }
        }
        // Ensure we resolve even if close event doesn't fire
        setTimeout(cleanup, 100)
      }, 500)
    })
  }

  stopAll(): void {
    for (const [projectPath, proc] of this.processes) {
      try {
        proc.kill('SIGTERM')
      } catch {
        // Ignore errors during cleanup
      }
      this.processes.delete(projectPath)
    }
  }

  isRunning(projectPath: string): boolean {
    return this.processes.has(projectPath)
  }

  /**
   * Process a single line, handling multi-line boxed format
   * Returns a PailLogEntry when a complete log entry is parsed
   */
  private processLine(projectPath: string, line: string): PailLogEntry | null {
    const lineBuffer = this.lineBuffers.get(projectPath) || []

    // Skip metadata lines (INFO, verbose hints, etc.)
    if (this.isMetadataLine(line)) {
      return null
    }

    // Check if this is the start of a boxed log entry: ┌ 20:35:55 INFO ─────
    const headerMatch = line.match(/^┌\s*([\d:]+)\s+(\w+)\s*─+/)
    if (headerMatch) {
      // Start collecting lines for this box
      this.lineBuffers.set(projectPath, [line])
      return null
    }

    // Check if this is the end of a boxed entry: └─────── artisan tinker ┘
    if (line.match(/^└─+.*┘\s*$/)) {
      lineBuffer.push(line)
      const entry = this.parseBoxedOutput(lineBuffer)
      this.lineBuffers.set(projectPath, [])
      return entry
    }

    // If we're currently collecting a box, add this line
    if (lineBuffer.length > 0) {
      lineBuffer.push(line)
      this.lineBuffers.set(projectPath, lineBuffer)
      return null
    }

    // Not in a box - try to parse as standard format
    return this.parsePailOutput(line)
  }

  /**
   * Check if line is a metadata/status line that should be skipped
   */
  private isMetadataLine(line: string): boolean {
    const trimmed = line.trim()

    // Skip "INFO Tailing application logs" and similar status messages
    if (/^\s*INFO\s+/i.test(trimmed)) {
      return true
    }

    // Skip verbose hints: "Use -v|-vv to show more details"
    if (/^Use\s+-v/i.test(trimmed)) {
      return true
    }

    // Skip "Press Ctrl+C to exit" messages
    if (/Press\s+Ctrl\+C/i.test(trimmed)) {
      return true
    }

    return false
  }

  /**
   * Parse a complete boxed output from Laravel Pail
   * Format:
   * ┌ 20:35:55 INFO ───────────────────────────────────────────────────────────────┐
   * │ hello info                                                                   │
   * └────────────────────────────────────────────────────────────────── artisan tinker ┘
   */
  private parseBoxedOutput(lines: string[]): PailLogEntry | null {
    if (lines.length < 2) {
      return null
    }

    const id = `pail_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`

    // Parse header line: ┌ 20:35:55 INFO ─────
    const headerMatch = lines[0].match(/^┌\s*([\d:]+)\s+(\w+)\s*─+/)
    if (!headerMatch) {
      return null
    }

    const [, timeStr, levelStr] = headerMatch
    const level = this.parseLevel(levelStr)

    // Build timestamp from time string (use today's date)
    const today = new Date()
    const [hours, minutes, seconds] = timeStr.split(':').map(Number)
    today.setHours(hours, minutes, seconds, 0)
    const timestamp = today.toISOString()

    // Extract message from content lines (between header and footer)
    const messageLines: string[] = []
    for (let i = 1; i < lines.length - 1; i++) {
      const contentLine = lines[i]
      // Remove box characters │ from start and end
      const content = contentLine
        .replace(/^│\s*/, '')
        .replace(/\s*│\s*$/, '')
        .trim()
      if (content) {
        messageLines.push(content)
      }
    }

    const message = messageLines.join('\n')
    const raw = lines.join('\n')

    return { id, timestamp, level, message, raw }
  }

  private parsePailOutput(line: string): PailLogEntry | null {
    // Pail outputs logs in various formats depending on Laravel version
    // Common format: [2024-01-01 12:00:00] local.INFO: Message {"context": "data"}
    // Or: 2024-01-01 12:00:00 INFO Message

    const id = `pail_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    const timestamp = new Date().toISOString()

    // Try to parse Laravel log format
    const laravelMatch = line.match(/^\[?([\d-]+\s+[\d:]+)\]?\s+\w+\.(\w+):\s+(.*)$/i)
    if (laravelMatch) {
      const [, , levelStr, rest] = laravelMatch
      const level = this.parseLevel(levelStr)

      // Try to extract JSON context
      const jsonMatch = rest.match(/^(.*?)\s+(\{.*\}|\[.*\])$/)
      if (jsonMatch) {
        const [, message, jsonStr] = jsonMatch
        try {
          const context = JSON.parse(jsonStr)
          return { id, timestamp, level, message: message.trim(), context, raw: line }
        } catch {
          // JSON parse failed, use full rest as message
        }
      }

      return { id, timestamp, level, message: rest.trim(), raw: line }
    }

    // Try simpler format: timestamp LEVEL message
    const simpleMatch = line.match(/^[\d-]+\s+[\d:]+\s+(\w+)\s+(.*)$/i)
    if (simpleMatch) {
      const [, levelStr, message] = simpleMatch
      const level = this.parseLevel(levelStr)
      return { id, timestamp, level, message: message.trim(), raw: line }
    }

    // Skip empty or whitespace-only lines
    if (!line.trim()) {
      return null
    }

    // Fallback: treat entire line as info message (but only if not a box character line)
    if (!line.match(/^[│┌┐└┘─]+/)) {
      return { id, timestamp, level: 'info', message: line.trim(), raw: line }
    }

    return null
  }

  private parseLevel(levelStr: string): PailLogEntry['level'] {
    const level = levelStr.toLowerCase()
    switch (level) {
      case 'debug':
        return 'debug'
      case 'info':
        return 'info'
      case 'notice':
        return 'notice'
      case 'warning':
      case 'warn':
        return 'warning'
      case 'error':
      case 'err':
        return 'error'
      case 'critical':
      case 'crit':
        return 'critical'
      case 'alert':
        return 'alert'
      case 'emergency':
      case 'emerg':
        return 'emergency'
      default:
        return 'info'
    }
  }
}

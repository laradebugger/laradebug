/**
 * Logger service for the main process
 * Provides structured logging with configurable log levels
 */

export type LogLevel = 'debug' | 'info' | 'warn' | 'error'

interface LogEntry {
  level: LogLevel
  message: string
  timestamp: string
  args?: unknown[]
}

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3
}

class LoggerService {
  private level: LogLevel
  private isDevelopment: boolean

  constructor(level: LogLevel = 'info') {
    this.level = level
    this.isDevelopment = process.env.NODE_ENV === 'development'
  }

  /**
   * Set the minimum log level
   */
  setLevel(level: LogLevel): void {
    this.level = level
  }

  /**
   * Get the current log level
   */
  getLevel(): LogLevel {
    return this.level
  }

  /**
   * Check if a log level should be logged
   */
  private shouldLog(level: LogLevel): boolean {
    return LOG_LEVELS[level] >= LOG_LEVELS[this.level]
  }

  /**
   * Format a log entry
   */
  private formatEntry(level: LogLevel, message: string, args: unknown[]): LogEntry {
    return {
      level,
      message,
      timestamp: new Date().toISOString(),
      args: args.length > 0 ? args : undefined
    }
  }

  /**
   * Output log to console with appropriate method
   */
  private output(entry: LogEntry): void {
    const prefix = `[${entry.timestamp}] [${entry.level.toUpperCase()}]`
    const fullMessage = `${prefix} ${entry.message}`

    switch (entry.level) {
      case 'debug':
        if (entry.args) {
          console.debug(fullMessage, ...entry.args)
        } else {
          console.debug(fullMessage)
        }
        break
      case 'info':
        if (entry.args) {
          console.info(fullMessage, ...entry.args)
        } else {
          console.info(fullMessage)
        }
        break
      case 'warn':
        if (entry.args) {
          console.warn(fullMessage, ...entry.args)
        } else {
          console.warn(fullMessage)
        }
        break
      case 'error':
        if (entry.args) {
          console.error(fullMessage, ...entry.args)
        } else {
          console.error(fullMessage)
        }
        break
    }
  }

  /**
   * Log a debug message (lowest priority, only in development)
   */
  debug(message: string, ...args: unknown[]): void {
    if (!this.isDevelopment) return
    if (!this.shouldLog('debug')) return
    this.output(this.formatEntry('debug', message, args))
  }

  /**
   * Log an info message
   */
  info(message: string, ...args: unknown[]): void {
    if (!this.shouldLog('info')) return
    this.output(this.formatEntry('info', message, args))
  }

  /**
   * Log a warning message
   */
  warn(message: string, ...args: unknown[]): void {
    if (!this.shouldLog('warn')) return
    this.output(this.formatEntry('warn', message, args))
  }

  /**
   * Log an error message
   */
  error(message: string, ...args: unknown[]): void {
    if (!this.shouldLog('error')) return
    this.output(this.formatEntry('error', message, args))
  }

  /**
   * Create a child logger with a prefix
   */
  child(prefix: string): ChildLogger {
    return new ChildLogger(this, prefix)
  }
}

/**
 * Child logger that prefixes all messages
 */
class ChildLogger {
  constructor(
    private parent: LoggerService,
    private prefix: string
  ) {}

  debug(message: string, ...args: unknown[]): void {
    this.parent.debug(`[${this.prefix}] ${message}`, ...args)
  }

  info(message: string, ...args: unknown[]): void {
    this.parent.info(`[${this.prefix}] ${message}`, ...args)
  }

  warn(message: string, ...args: unknown[]): void {
    this.parent.warn(`[${this.prefix}] ${message}`, ...args)
  }

  error(message: string, ...args: unknown[]): void {
    this.parent.error(`[${this.prefix}] ${message}`, ...args)
  }
}

// Export a singleton instance
export const logger = new LoggerService(
  process.env.NODE_ENV === 'development' ? 'debug' : 'info'
)

// Export the class for testing or creating additional instances
export { LoggerService, ChildLogger }

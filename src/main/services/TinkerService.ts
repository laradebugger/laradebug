import { spawn } from 'child_process'
import { EventEmitter } from 'events'
import { validateProjectPath } from '../../shared/validation'
import { validateDockerSettings, buildTinkerCommand } from '../utils'
import { validateSshSettings } from '../utils/validateDockerSettings'
import { buildSshTinkerCommand } from '../utils/tinkerCommand'
import { settingsService } from './SettingsService'
import { projectService } from './ProjectService'
import type {
  OutputFormat,
  SQLQuery,
  HttpRequest,
  ExecutionResult,
  DockerSettings,
  SshSettings
} from '../../shared/types'
import type { ChildProcess } from 'child_process'

// Re-export types for backwards compatibility
export type { OutputFormat, SQLQuery, HttpRequest, ExecutionResult } from '../../shared/types'

interface TinkerSession {
  id: string
  projectPath: string
  variables: Map<string, string> // Store variable declarations for persistence
}

export class TinkerService extends EventEmitter {
  private sessions: Map<string, TinkerSession> = new Map()
  private runningProcesses: Map<string, { process: ChildProcess; timeoutHandle: NodeJS.Timeout }> =
    new Map()
  private readonly DEFAULT_TIMEOUT_MS = 30000
  private readonly MAX_CONCURRENT = 5

  // SQL query log marker - used to identify query log output
  private readonly SQL_LOG_MARKER = '___LARADEBUG_SQL_LOG___'
  // HTTP request log marker - used to identify HTTP log output
  private readonly HTTP_LOG_MARKER = '___LARADEBUG_HTTP_LOG___'

  // Pre-compiled regex patterns for better performance
  private readonly sqlLogRegex: RegExp
  private readonly httpLogRegex: RegExp

  constructor() {
    super()
    // Compile regex patterns once in constructor
    this.sqlLogRegex = new RegExp(`${this.SQL_LOG_MARKER}(.+?)${this.SQL_LOG_MARKER}`, 's')
    this.httpLogRegex = new RegExp(`${this.HTTP_LOG_MARKER}(.+?)${this.HTTP_LOG_MARKER}`, 's')
  }

  /**
   * Attach or detach handlers to/from child process
   */
  private manageProcessHandlers(
    childProc: ChildProcess,
    handlers: {
      stdout?: (data: Buffer) => void
      stderr?: (data: Buffer) => void
      close: (code: number | null) => void
      error: (err: Error) => void
    },
    attach: boolean
  ): void {
    const method = attach ? 'on' : 'off'
    if (handlers.stdout) childProc.stdout?.[method]('data', handlers.stdout)
    if (handlers.stderr) childProc.stderr?.[method]('data', handlers.stderr)
    childProc[method]('close', handlers.close)
    childProc[method]('error', handlers.error)
  }

  /**
   * Wrap code with query logging setup and teardown
   */
  private wrapWithQueryLogging(code: string): string {
    // Enable query logging at start, output queries as JSON at end
    const prefix = `DB::enableQueryLog();`
    const suffix = `echo "\\n${this.SQL_LOG_MARKER}" . json_encode(DB::getQueryLog()) . "${this.SQL_LOG_MARKER}";`
    return `${prefix} ${code}; ${suffix}`
  }

  /**
   * Extract SQL queries from output and return cleaned output
   */
  private extractSqlQueries(output: string): { cleanOutput: string; queries: SQLQuery[] } {
    const match = output.match(this.sqlLogRegex)

    if (!match) {
      return { cleanOutput: output, queries: [] }
    }

    try {
      const queryLog = JSON.parse(match[1]) as Array<{
        query: string
        bindings: unknown[]
        time: number
      }>

      const queries: SQLQuery[] = queryLog.map((q) => ({
        query: q.query,
        bindings: q.bindings || [],
        time: q.time || 0
      }))

      // Remove the SQL log from output
      const cleanOutput = output.replace(this.sqlLogRegex, '').trim()

      return { cleanOutput, queries }
    } catch {
      return { cleanOutput: output, queries: [] }
    }
  }

  /**
   * Wrap code with HTTP request logging setup
   */
  private wrapWithHttpLogging(code: string): string {
    const setupCode = `
$__laradebug_http = [];
$__laradebug_http_start = [];

\\Illuminate\\Support\\Facades\\Event::listen(
    \\Illuminate\\Http\\Client\\Events\\RequestSending::class,
    function($event) use (&$__laradebug_http, &$__laradebug_http_start) {
        $id = uniqid('http_');
        $__laradebug_http_start[$id] = microtime(true);
        $__laradebug_http[$id] = [
            'id' => $id,
            'timestamp' => date('c'),
            'method' => $event->request->method(),
            'url' => $event->request->url(),
            'requestHeaders' => $event->request->headers(),
            'requestBody' => $event->request->body(),
            'statusCode' => null,
            'responseHeaders' => [],
            'responseBody' => null,
            'duration' => null,
            'error' => null,
        ];
    }
);

\\Illuminate\\Support\\Facades\\Event::listen(
    \\Illuminate\\Http\\Client\\Events\\ResponseReceived::class,
    function($event) use (&$__laradebug_http, &$__laradebug_http_start) {
        foreach ($__laradebug_http as $id => &$req) {
            if ($req['statusCode'] === null) {
                $req['statusCode'] = $event->response->status();
                $req['responseHeaders'] = $event->response->headers();
                $req['responseBody'] = $event->response->body();
                $req['duration'] = isset($__laradebug_http_start[$id])
                    ? round((microtime(true) - $__laradebug_http_start[$id]) * 1000)
                    : null;
                break;
            }
        }
    }
);

\\Illuminate\\Support\\Facades\\Event::listen(
    \\Illuminate\\Http\\Client\\Events\\ConnectionFailed::class,
    function($event) use (&$__laradebug_http) {
        foreach ($__laradebug_http as $id => &$req) {
            if ($req['statusCode'] === null) {
                $req['error'] = 'Connection failed';
                break;
            }
        }
    }
);
`
    const suffix = `echo "\\n${this.HTTP_LOG_MARKER}" . json_encode(array_values($__laradebug_http)) . "${this.HTTP_LOG_MARKER}";`
    return `${setupCode} ${code}; ${suffix}`
  }

  /**
   * Extract HTTP requests from output and return cleaned output
   */
  private extractHttpRequests(output: string): { cleanOutput: string; requests: HttpRequest[] } {
    const match = output.match(this.httpLogRegex)

    if (!match) {
      return { cleanOutput: output, requests: [] }
    }

    try {
      const httpLog = JSON.parse(match[1]) as HttpRequest[]

      // Remove the HTTP log from output
      const cleanOutput = output.replace(this.httpLogRegex, '').trim()

      return { cleanOutput, requests: httpLog }
    } catch {
      return { cleanOutput: output, requests: [] }
    }
  }

  /**
   * Check if code contains output statements and wrap expressions with dump() for timeline output
   */
  private prepareCode(code: string): string {
    const trimmedCode = code.trim()

    // Output patterns that indicate the user wants specific output handling
    const outputPatterns = [
      /\becho\b/,
      /\bprint\b/,
      /\bprint_r\s*\(/,
      /\bvar_dump\s*\(/,
      /\bvar_export\s*\(/,
      /\bdump\s*\(/,
      /\bdd\s*\(/,
      /\bray\s*\(/
    ]

    // Check if any output statement exists
    const hasOutputStatement = outputPatterns.some((pattern) => pattern.test(trimmedCode))

    if (hasOutputStatement) {
      return code
    }

    // Split into statements
    const statements = this.splitStatements(trimmedCode)

    if (statements.length === 0) {
      return code
    }

    // Patterns for statements that should NOT be wrapped (they don't return useful values)
    const skipPatterns = [
      /^\s*use\s+/,
      /^\s*namespace\s+/,
      /^\s*class\s+/,
      /^\s*function\s+/,
      /^\s*if\s*\(/,
      /^\s*foreach\s*\(/,
      /^\s*for\s*\(/,
      /^\s*while\s*\(/,
      /^\s*switch\s*\(/,
      /^\s*try\s*\{/,
      /^\s*return\s+/,
      /^\s*\/\//,
      /^\s*\/\*/
    ]

    // Process each statement and wrap expressions that produce values
    const wrappedStatements: string[] = []
    let expressionIndex = 0

    for (const stmt of statements) {
      const trimmedStmt = stmt.trim()

      if (!trimmedStmt) {
        continue
      }

      // Check if this is a line comment - keep it but add a newline after to prevent it from commenting out code
      if (/^\s*\/\//.test(trimmedStmt)) {
        wrappedStatements.push(trimmedStmt + '\n')
        continue
      }

      // Check if this statement should be skipped
      const shouldSkip = skipPatterns.some((pattern) => pattern.test(trimmedStmt))

      if (shouldSkip) {
        wrappedStatements.push(trimmedStmt)
        continue
      }

      // Check for variable assignment - keep assignment but add dump after
      const assignmentMatch = trimmedStmt.match(/^\s*(\$[\w]+)\s*=\s*(.+)$/)
      if (assignmentMatch) {
        const varName = assignmentMatch[1]
        expressionIndex++
        // Add a marker comment for timeline display, then dump the variable
        wrappedStatements.push(
          `${trimmedStmt}; echo "\\n--- Expression ${expressionIndex}: ${this.escapeForEcho(trimmedStmt)} ---\\n"; dump(${varName})`
        )
        continue
      }

      // Regular expression - wrap with dump and add marker
      expressionIndex++
      wrappedStatements.push(
        `echo "\\n--- Expression ${expressionIndex}: ${this.escapeForEcho(trimmedStmt)} ---\\n"; dump(${trimmedStmt})`
      )
    }

    // If no expressions were wrapped, return original code
    if (expressionIndex === 0) {
      return code
    }

    return wrappedStatements.join('; ')
  }

  /**
   * Escape a string for use in PHP echo
   */
  private escapeForEcho(str: string): string {
    return (
      str
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"')
        .replace(/\$/g, '\\$')
        .replace(/\n/g, ' ')
        .substring(0, 60) + (str.length > 60 ? '...' : '')
    )
  }

  /**
   * Split code into statements, respecting strings and nested structures
   */
  private splitStatements(code: string): string[] {
    const statements: string[] = []
    let current = ''
    let inString = false
    let stringChar = ''
    let depth = 0 // Track (), [], {} depth
    let inLineComment = false

    for (let i = 0; i < code.length; i++) {
      const char = code[i]
      const prevChar = code[i - 1]
      const nextChar = code[i + 1]

      // Handle line comment start
      if (!inString && char === '/' && nextChar === '/') {
        inLineComment = true
      }

      // Handle newlines - end line comments and can act as statement separator
      if (char === '\n') {
        if (inLineComment) {
          // End of line comment - save it as a separate statement
          if (current.trim()) {
            statements.push(current.trim())
          }
          current = ''
          inLineComment = false
          continue
        }
      }

      // Handle string boundaries (not in comments)
      if (!inLineComment && (char === '"' || char === "'") && prevChar !== '\\') {
        if (!inString) {
          inString = true
          stringChar = char
        } else if (char === stringChar) {
          inString = false
        }
      }

      // Track bracket depth when not in string or comment
      if (!inString && !inLineComment) {
        if (char === '(' || char === '[' || char === '{') {
          depth++
        } else if (char === ')' || char === ']' || char === '}') {
          depth--
        }
      }

      // Split on semicolon only if not in string, not in comment, and at depth 0
      if (char === ';' && !inString && !inLineComment && depth === 0) {
        if (current.trim()) {
          statements.push(current.trim())
        }
        current = ''
      } else {
        current += char
      }
    }

    // Add remaining content
    if (current.trim()) {
      statements.push(current.trim())
    }

    return statements
  }

  /**
   * Detect the format of the output for syntax highlighting
   */
  private detectOutputFormat(output: string): OutputFormat {
    const trimmed = output.trim()

    if (!trimmed) {
      return 'plain'
    }

    // Check for timeline markers (multi-expression output) - always php-dump format
    if (/---\s*Expression\s*\d+:/.test(trimmed)) {
      return 'php-dump'
    }

    // Check for PHP dump format (from dump() or var_dump())
    // Patterns like: App\Models\User {#123 or array:3 [ or ^ "string"
    if (
      /^[A-Z][a-zA-Z\\]+\s*\{#\d+/.test(trimmed) || // Object dump: App\Models\User {#123
      /^array:\d+\s*\[/.test(trimmed) || // Array dump: array:3 [
      /^\^?\s*".*"$/.test(trimmed) || // String dump: ^ "value" or "value"
      /^#\d+\s+[A-Z]/.test(trimmed) || // Numbered object: #123 User
      /^\^\s*[A-Z][a-zA-Z\\]+\s*\{/.test(trimmed) // Caret object: ^ App\Models\User {
    ) {
      return 'php-dump'
    }

    // Check for JSON (starts with { or [ and is valid JSON-like structure)
    if (
      (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
      (trimmed.startsWith('[') && trimmed.endsWith(']'))
    ) {
      try {
        JSON.parse(trimmed)
        return 'json'
      } catch {
        // Not valid JSON, check if it looks JSON-like anyway
        if (/^\s*[\[{]/.test(trimmed) && /[\]}]\s*$/.test(trimmed)) {
          // Could be pretty-printed JSON with some issues
          if (/"[^"]*"\s*:/.test(trimmed)) {
            return 'json'
          }
        }
      }
    }

    // Check for XML/HTML
    if (trimmed.startsWith('<?xml') || /^<[a-zA-Z][^>]*>/.test(trimmed)) {
      if (trimmed.includes('<!DOCTYPE html') || /<html[\s>]/i.test(trimmed)) {
        return 'html'
      }
      return 'xml'
    }

    // Check for HTML fragments
    if (/<[a-z]+[^>]*>/i.test(trimmed) && /<\/[a-z]+>/i.test(trimmed)) {
      return 'html'
    }

    // Split into lines for multi-line format detection
    const lines = trimmed.split('\n')

    // Check for CSV (multiple lines with consistent comma/semicolon separation)
    // Skip CSV detection if output contains timeline markers or PHP dump patterns
    const hasTimelineMarkers = /---\s*Expression\s*\d+:/.test(trimmed)
    const hasPhpDumpPatterns = /\{#\d+/.test(trimmed) || /^array:\d+\s*\[/m.test(trimmed)

    if (!hasTimelineMarkers && !hasPhpDumpPatterns) {
      if (lines.length > 1) {
        const firstLineCommas = (lines[0].match(/,/g) || []).length
        const firstLineSemicolons = (lines[0].match(/;/g) || []).length
        const delimiter = firstLineCommas >= firstLineSemicolons ? ',' : ';'
        const delimCount = delimiter === ',' ? firstLineCommas : firstLineSemicolons

        if (delimCount >= 1) {
          // Check if most lines have similar delimiter count
          let consistentLines = 0
          for (const line of lines.slice(1, 5)) {
            // Check first few lines
            const count = (line.match(new RegExp(delimiter, 'g')) || []).length
            if (Math.abs(count - delimCount) <= 1) {
              consistentLines++
            }
          }
          if (consistentLines >= Math.min(2, lines.length - 1)) {
            return 'csv'
          }
        }
      }
    }

    // Check for SQL-like output
    if (
      /^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP)\s/i.test(trimmed) ||
      /^\+[-+]+\+$/.test(lines[0]) // MySQL table format
    ) {
      return 'sql'
    }

    return 'plain'
  }

  async startSession(projectPath: string): Promise<string> {
    // Validate project path to prevent running arbitrary code in wrong directories
    validateProjectPath(projectPath)

    const sessionId = crypto.randomUUID()

    const session: TinkerSession = {
      id: sessionId,
      projectPath,
      variables: new Map()
    }

    this.sessions.set(sessionId, session)
    return sessionId
  }

  async execute(
    sessionId: string,
    code: string,
    options: {
      interceptHttp?: boolean
      interceptSql?: boolean
      timeout?: number
      executionId?: string
      sshSettings?: SshSettings
      enableDebugger?: boolean
    } = {}
  ): Promise<ExecutionResult> {
    if (this.runningProcesses.size >= this.MAX_CONCURRENT) {
      return {
        success: false,
        output: '',
        error: 'Too many concurrent executions. Cancel a running one first.',
        executionTime: 0,
        outputFormat: 'plain',
        sqlQueries: [],
        httpRequests: []
      }
    }

    const session = this.sessions.get(sessionId)

    if (!session) {
      return {
        success: false,
        output: '',
        error: 'Session not found',
        executionTime: 0,
        outputFormat: 'plain',
        sqlQueries: [],
        httpRequests: []
      }
    }

    const startTime = Date.now()

    // Prepare code - wrap with dump() if no output statement present
    let preparedCode = this.prepareCode(code)

    // Wrap with HTTP logging if enabled
    if (options.interceptHttp) {
      preparedCode = this.wrapWithHttpLogging(preparedCode)
    }

    // Wrap with query logging if enabled
    const codeWithQueryLog =
      options.interceptSql !== false ? this.wrapWithQueryLogging(preparedCode) : preparedCode

    // Get project settings
    const project = projectService.getProjectByPath(session.projectPath)
    const dockerSettings = project?.docker
    const sshSettings = options.sshSettings

    return new Promise((resolve) => {
      const extraEnv = options.executionId ? { LARADEBUG_EXECUTION_ID: options.executionId } : {}
      let command: string
      let args: string[]
      let spawnOptions: import('child_process').SpawnOptions

      if (sshSettings) {
        // SSH remote execution - validate SSH settings
        validateSshSettings(sshSettings)
        const tinkerCmd = buildSshTinkerCommand(codeWithQueryLog, sshSettings, extraEnv, {
          enableDebugger: options.enableDebugger
        })
        command = tinkerCmd.command
        args = tinkerCmd.args
        spawnOptions = tinkerCmd.options
      } else {
        // Local execution - validate Docker settings for security
        validateDockerSettings(session.projectPath, dockerSettings)
        const tinkerCmd = buildTinkerCommand(
          session.projectPath,
          codeWithQueryLog,
          dockerSettings,
          extraEnv
        )
        command = tinkerCmd.command
        args = tinkerCmd.args
        spawnOptions = tinkerCmd.options
      }

      const childProc = spawn(command, args, spawnOptions)

      let stdout = ''
      let stderr = ''
      let resolved = false
      let cleanup: () => void

      // Helper to resolve only once and clean up listeners
      const resolveOnce = (result: ExecutionResult): void => {
        if (resolved) return
        resolved = true
        const tracked = this.runningProcesses.get(sessionId)
        if (tracked) {
          clearTimeout(tracked.timeoutHandle)
          this.runningProcesses.delete(sessionId)
        }
        cleanup()
        resolve(result)
      }

      const handlers = {
        stdout: (data: Buffer): void => {
          const str = data.toString()
          stdout += str
          this.emit('output', sessionId, str)
        },
        stderr: (data: Buffer): void => {
          const str = data.toString()
          stderr += str
          this.emit('error', sessionId, str)
        },
        close: (exitCode: number | null): void => {
          const executionTime = Date.now() - startTime
          // Clean up dump() file path comments and aliasing messages
          const rawOutput = stdout
            .trim()
            .replace(/\s*\/\/\s*vendor\/.*?:\d+$/gm, '')
            .replace(/^\[!\].*?Tinker session\.?\s*\n?/gm, '')
            .replace(/<\/?(?:info|comment|question|error|warning|return|aside|hidden)>/gi, '')
            .replace(/<(?:fg|bg|options)=[^>]+>/gi, '')
            .replace(/<\/>/g, '')
            .trim()

          // Extract SQL queries from output
          const { cleanOutput: afterSql, queries } = this.extractSqlQueries(rawOutput)

          // Extract HTTP requests from output
          const { cleanOutput, requests } = this.extractHttpRequests(afterSql)
          const outputFormat = this.detectOutputFormat(cleanOutput)

          if (exitCode === 0) {
            resolveOnce({
              success: true,
              output: cleanOutput,
              executionTime,
              outputFormat,
              sqlQueries: queries,
              httpRequests: requests
            })
          } else {
            resolveOnce({
              success: false,
              output: cleanOutput,
              error: stderr.trim() || `Process exited with code ${exitCode}`,
              executionTime,
              outputFormat,
              sqlQueries: queries,
              httpRequests: requests
            })
          }
        },
        error: (err: Error): void => {
          resolveOnce({
            success: false,
            output: '',
            error: err.message,
            executionTime: Date.now() - startTime,
            outputFormat: 'plain',
            sqlQueries: [],
            httpRequests: []
          })
        }
      }

      cleanup = () => this.manageProcessHandlers(childProc, handlers, false)
      this.manageProcessHandlers(childProc, handlers, true)

      // Timeout handler - use option, settings, or default
      const timeout =
        options.timeout ?? settingsService.get('defaultTimeout') ?? this.DEFAULT_TIMEOUT_MS
      const timeoutHandle = setTimeout(() => {
        if (!childProc.killed && !resolved) {
          childProc.kill()
          const output = stdout.trim()
          resolveOnce({
            success: false,
            output,
            error: `Execution timeout (${timeout / 1000}s)`,
            executionTime: Date.now() - startTime,
            outputFormat: this.detectOutputFormat(output),
            sqlQueries: [],
            httpRequests: []
          })
        }
      }, timeout)

      // Track the running process so it can be cancelled
      this.runningProcesses.set(sessionId, { process: childProc, timeoutHandle })
    })
  }

  cancelExecution(sessionId: string): boolean {
    const tracked = this.runningProcesses.get(sessionId)
    if (!tracked) return false
    try {
      tracked.process.kill('SIGTERM')
    } catch {
      /* already dead */
    }
    // Force kill after 2s
    setTimeout(() => {
      if (this.runningProcesses.has(sessionId)) {
        try {
          tracked.process.kill('SIGKILL')
        } catch {
          /* already dead */
        }
        this.runningProcesses.delete(sessionId)
      }
    }, 2000)
    return true
  }

  async stopSession(sessionId: string): Promise<void> {
    if (this.sessions.has(sessionId)) {
      this.cancelExecution(sessionId)
      this.sessions.delete(sessionId)
      this.emit('sessionClosed', sessionId)
    }
  }

  isSessionActive(sessionId: string): boolean {
    return this.sessions.has(sessionId)
  }

  getActiveSessions(): string[] {
    return Array.from(this.sessions.keys())
  }

  async stopAllSessions(): Promise<void> {
    // Cancel all running processes first
    for (const sessionId of this.runningProcesses.keys()) {
      this.cancelExecution(sessionId)
    }
    // Emit sessionClosed for each session before clearing
    for (const sessionId of this.sessions.keys()) {
      this.emit('sessionClosed', sessionId)
    }
    this.sessions.clear()
  }

  /**
   * Test connection to Docker/local PHP by running a simple command
   */
  async testConnection(
    projectPath: string,
    dockerSettings?: DockerSettings
  ): Promise<{
    success: boolean
    phpVersion?: string
    laravelVersion?: string
    error?: string
  }> {
    // Validate Docker settings for security
    validateDockerSettings(projectPath, dockerSettings)

    const testCode = 'echo json_encode(["php" => PHP_VERSION, "laravel" => app()->version()])'

    const { command, args, options } = buildTinkerCommand(projectPath, testCode, dockerSettings)

    type TestConnectionResult = {
      success: boolean
      phpVersion?: string
      laravelVersion?: string
      error?: string
    }

    return new Promise((resolve) => {
      const childProc = spawn(command, args, options)
      let stdout = ''
      let stderr = ''
      let resolved = false
      let cleanup: () => void

      // Helper to resolve only once and clean up listeners
      const resolveOnce = (result: TestConnectionResult): void => {
        if (resolved) return
        resolved = true
        cleanup()
        resolve(result)
      }

      const handlers = {
        stdout: (data: Buffer): void => {
          stdout += data.toString()
        },
        stderr: (data: Buffer): void => {
          stderr += data.toString()
        },
        close: (exitCode: number | null): void => {
          if (exitCode === 0) {
            try {
              // Parse the JSON output
              const cleanOutput = stdout.trim()
              const jsonMatch = cleanOutput.match(/\{[^}]+\}/)
              if (jsonMatch) {
                const info = JSON.parse(jsonMatch[0])
                resolveOnce({
                  success: true,
                  phpVersion: info.php,
                  laravelVersion: info.laravel
                })
              } else {
                resolveOnce({
                  success: true,
                  phpVersion: 'unknown',
                  laravelVersion: 'unknown'
                })
              }
            } catch {
              resolveOnce({
                success: true,
                phpVersion: 'unknown',
                laravelVersion: 'unknown'
              })
            }
          } else {
            resolveOnce({
              success: false,
              error: stderr.trim() || `Command failed with exit code ${exitCode}`
            })
          }
        },
        error: (err: Error): void => {
          resolveOnce({
            success: false,
            error: err.message
          })
        }
      }

      cleanup = () => this.manageProcessHandlers(childProc, handlers, false)
      this.manageProcessHandlers(childProc, handlers, true)

      // 10 second timeout for connection test
      setTimeout(() => {
        if (!childProc.killed && !resolved) {
          childProc.kill()
          resolveOnce({
            success: false,
            error: 'Connection test timed out (10s)'
          })
        }
      }, 10000)
    })
  }
}

// Export singleton instance
export const tinkerService = new TinkerService()

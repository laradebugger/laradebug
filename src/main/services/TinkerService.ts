import { randomUUID } from 'crypto'
import { EventEmitter } from 'events'
import { spawn } from 'child_process'
import { validateProjectPath } from '../../shared/validation'
import { validateDockerSettings } from '../utils/validateDockerSettings'
import { buildTinkerCommand } from '../utils/tinkerCommand'
import { buildRunnerSource, CodeTooLargeError } from '../utils/runnerSource'
import { phpRunner } from './PhpRunner'
import type { RunOutcome } from './PhpRunner'
import { settingsService } from './SettingsService'
import { DEFAULT_VALUE_CAPTURE } from '../../shared/types'
import type { RelationLoadInput, ValueNode, RunSource, ProjectInfo } from '../../shared/types'
import { projectService } from './ProjectService'
import type {
  ExecutionResult,
  RunBlock,
  RunStatus,
  ResultMode,
  SQLQuery,
  HttpRequest,
  NormalizedException,
  SshSettings,
  DockerSettings
} from '../../shared/types'
import type { ChildProcess } from 'child_process'

// Re-export types for backwards compatibility
export type { ExecutionResult, SQLQuery, HttpRequest } from '../../shared/types'

interface TinkerSession {
  id: string
  projectPath: string
  currentRunId: string | null
}

export interface ExecuteOptions {
  interceptHttp?: boolean
  interceptSql?: boolean
  timeout?: number
  executionId?: string
  sshSettings?: SshSettings
  enableDebugger?: boolean
  resultMode?: ResultMode
}

const DEFAULT_TIMEOUT_MS = 30000

// Run ids go into the remote command line and the pkill pattern, so only plain tokens are accepted
const RUN_ID_PATTERN = /^[A-Za-z0-9-]+$/
// A relation load names a class and a method; anything else is refused before any PHP is built
const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/
const CLASS_NAME = /^[A-Za-z_][A-Za-z0-9_\\]*$/

/**
 * Tinker and psysh add noise to what the code prints: the class-alias notice,
 * the `// vendor/psy/...` source comment after a dump(), and console
 * formatter tags that Laravel's output style does not render.
 */
export function cleanTinkerText(text: string): string {
  return text
    .replace(/^\[!\].*?Tinker session\.?\s*\n?/gm, '')
    .replace(/\s*\/\/\s*vendor\/.*?:\d+$/gm, '')
    .replace(/<\/?(?:info|comment|question|error|warning|return|aside|hidden)>/gi, '')
    .replace(/<(?:fg|bg|options)=[^>]+>/gi, '')
    .replace(/<\/>/g, '')
}

/**
 * Plain-text form of a result, used for history, the copy button and the AI context.
 */
export function resultToPlainText(result: Omit<ExecutionResult, 'output'>): string {
  const parts: string[] = []
  for (const block of result.blocks) {
    if (block.kind === 'expression') {
      parts.push(`#${block.index} ${block.label}\n${block.text}`)
    } else if (block.kind === 'warning') {
      const where = block.line ? ` (line ${block.line})` : block.file ? ` (${block.file})` : ''
      parts.push(`${block.level}: ${block.message}${where}`)
    } else {
      parts.push(block.text)
    }
  }
  if (result.parseError) {
    parts.push(`Parse error on line ${result.parseError.line}: ${result.parseError.message}`)
  }
  if (result.exception) {
    const where = result.exception.line ? ` (line ${result.exception.line})` : ''
    parts.push(`${result.exception.class}: ${result.exception.message}${where}`)
  }
  if (result.blocks.length === 0 && !result.exception && !result.parseError && result.stderr) {
    parts.push(result.stderr)
  }
  return parts.join('\n\n')
}

export function emptyResult(status: RunStatus, stderr = ''): ExecutionResult {
  const base = {
    runId: `run_${randomUUID()}`,
    source: { kind: 'user' } as RunSource,
    status,
    resultMode: null,
    blocks: [] as RunBlock[],
    exception: null,
    parseError: null,
    notices: [] as string[],
    sqlQueries: [] as SQLQuery[],
    httpRequests: [] as HttpRequest[],
    stderr,
    exitCode: null,
    executionTime: 0
  }
  return { ...base, output: resultToPlainText(base) }
}

/**
 * Turns what the runner printed into the result the renderer shows.
 */
export function outcomeToResult(outcome: RunOutcome): ExecutionResult {
  const blocks: RunBlock[] = []
  const sqlQueries: SQLQuery[] = []
  const httpRequests: HttpRequest[] = []
  const notices: string[] = []
  let exception: NormalizedException | null = null
  let parseError: ExecutionResult['parseError'] = null
  let resultMode: ExecutionResult['resultMode'] = null
  let ended = false

  for (const item of outcome.items) {
    if (item.kind === 'text') {
      const text = cleanTinkerText(item.text).trim()
      if (text) blocks.push({ kind: 'output', text })
      continue
    }
    const record = item.record
    switch (record.type) {
      case 'start':
        resultMode = record.mode ?? null
        break
      case 'warning':
        blocks.push({
          kind: 'warning',
          level: record.level,
          message: record.message,
          line: record.isUser ? record.line : null,
          file: record.file,
          ...(record.origin ? { origin: record.origin } : {})
        })
        break
      case 'block':
        blocks.push({
          kind: 'expression',
          index: record.index,
          label: record.label,
          line: record.line,
          text: record.dump,
          ...(record.value ? { value: record.value } : {})
        })
        break
      case 'query':
        sqlQueries.push({
          query: record.query,
          bindings: record.bindings,
          time: record.time,
          connection: record.connection,
          ...(record.origin ? { origin: record.origin } : {})
        })
        break
      case 'request': {
        // The runner sends origin: null before the first marker; the type says absent
        const { origin, ...rest } = record.request
        httpRequests.push(origin ? record.request : rest)
        break
      }
      case 'exception': {
        const { type: _type, ...rest } = record
        exception = rest
        break
      }
      case 'parseError':
        parseError = { message: record.message, line: record.line }
        break
      case 'notice':
        notices.push(record.message)
        break
      case 'end':
        ended = true
        break
      case 'result':
        break
    }
  }

  let status: RunStatus
  if (outcome.end === 'cancelled' || outcome.end === 'timeout') {
    status = outcome.end
  } else if (outcome.end === 'spawnError' || outcome.end === 'refused') {
    status = 'error'
  } else if (exception || parseError) {
    status = 'error'
  } else if (outcome.exitCode !== 0 && !ended) {
    // php died before the runner could say why (missing binary, wrong directory)
    status = 'error'
  } else {
    status = 'ok'
  }

  const stderr = outcome.error ? outcome.error : outcome.stderr
  const base = {
    runId: `run_${randomUUID()}`,
    source: { kind: 'user' } as RunSource,
    status,
    resultMode,
    blocks,
    exception,
    parseError,
    notices,
    sqlQueries,
    httpRequests,
    stderr,
    exitCode: outcome.exitCode,
    executionTime: outcome.executionTime
  }
  return { ...base, output: resultToPlainText(base) }
}

export class TinkerService extends EventEmitter {
  private sessions: Map<string, TinkerSession> = new Map()

  async startSession(projectPath: string): Promise<string> {
    // Validate project path to prevent running arbitrary code in wrong directories
    validateProjectPath(projectPath)

    const sessionId = crypto.randomUUID()
    this.sessions.set(sessionId, { id: sessionId, projectPath, currentRunId: null })
    return sessionId
  }

  async execute(
    sessionId: string,
    code: string,
    options: ExecuteOptions = {}
  ): Promise<ExecutionResult> {
    const session = this.sessions.get(sessionId)
    if (!session) {
      return emptyResult('error', 'Session not found')
    }

    let source: string
    try {
      source = buildRunnerSource(code, {
        mode: 'tinker',
        captureSql: options.interceptSql !== false,
        valueLimits: settingsService.get('valueCapture') ?? DEFAULT_VALUE_CAPTURE,
        captureHttp: options.interceptHttp === true,
        resultMode: options.resultMode ?? 'auto'
      })
    } catch (error) {
      if (error instanceof CodeTooLargeError) return emptyResult('error', error.message)
      throw error
    }

    const runId = options.executionId ?? crypto.randomUUID()
    if (!RUN_ID_PATTERN.test(runId)) {
      return emptyResult('error', 'Invalid run id')
    }
    session.currentRunId = runId
    const project = projectService.getProjectByPath(session.projectPath)
    const timeoutMs = options.timeout ?? settingsService.get('defaultTimeout') ?? DEFAULT_TIMEOUT_MS

    try {
      const outcome = await phpRunner.run({
        runId,
        projectPath: session.projectPath,
        source,
        dockerSettings: options.sshSettings ? undefined : project?.docker,
        sshSettings: options.sshSettings,
        enableDebugger: options.enableDebugger,
        timeoutMs,
        extraEnv: { LARADEBUG_EXECUTION_ID: runId }
      })
      return outcomeToResult(outcome)
    } finally {
      if (session.currentRunId === runId) session.currentRunId = null
    }
  }

  cancelExecution(sessionId: string): boolean {
    const session = this.sessions.get(sessionId)
    if (!session?.currentRunId) return false
    return phpRunner.cancel(session.currentRunId)
  }

  /**
   * Loads one relation of one model through the runner's result mode. The
   * class, key and relation travel as base64 JSON — never in the source.
   */
  async loadRelation(
    projectPath: string,
    input: RelationLoadInput,
    sshSettings?: SshSettings
  ): Promise<ValueNode | null> {
    validateProjectPath(projectPath)
    if (!CLASS_NAME.test(input.class)) throw new Error('Not a class name')
    if (!IDENTIFIER.test(input.relation)) throw new Error('Not a relation name')
    const payload = Buffer.from(
      JSON.stringify({ class: input.class, key: input.key, relation: input.relation }),
      'utf8'
    ).toString('base64')
    // getRelationValue() would call any public method, so the method is checked the way
    // the capture lists relations: public, not static, no required parameters, returns a Relation
    const code = [
      `$p = json_decode(base64_decode('${payload}'), true);`,
      "if (!is_subclass_of($p['class'], \\Illuminate\\Database\\Eloquent\\Model::class)) { throw new \\RuntimeException($p['class'] . ' is not a model'); }",
      "$method = method_exists($p['class'], $p['relation']) ? new \\ReflectionMethod($p['class'], $p['relation']) : null;",
      '$type = $method ? $method->getReturnType() : null;',
      '$isRelation = $method && $method->isPublic() && !$method->isStatic() && $method->getNumberOfRequiredParameters() === 0',
      '  && $type instanceof \\ReflectionNamedType && !$type->isBuiltin()',
      '  && is_a($type->getName(), \\Illuminate\\Database\\Eloquent\\Relations\\Relation::class, true);',
      "if (!$isRelation) { throw new \\RuntimeException($p['relation'] . ' is not a relation of ' . $p['class']); }",
      "$model = $p['class']::query()->whereKey($p['key'])->first();",
      "return $model ? \\LaradebugRunner::capture($model->getRelationValue($p['relation'])) : null;"
    ].join('\n')
    const source = buildRunnerSource(code, {
      mode: 'result',
      captureSql: false,
      captureHttp: false,
      valueLimits: settingsService.get('valueCapture') ?? DEFAULT_VALUE_CAPTURE
    })
    const project = sshSettings ? null : projectService.getProjectByPath(projectPath)
    const timeoutMs = settingsService.get('defaultTimeout') ?? DEFAULT_TIMEOUT_MS
    const outcome = await phpRunner.run({
      runId: `rel-${crypto.randomUUID()}`,
      pool: 'database',
      projectPath,
      source,
      dockerSettings: project?.docker,
      sshSettings,
      timeoutMs
    })
    if (outcome.end === 'timeout') throw new Error(`Execution timeout (${timeoutMs / 1000}s)`)
    if (outcome.end === 'spawnError' || outcome.end === 'refused') {
      throw new Error(outcome.error ?? 'Could not start PHP')
    }
    for (const item of outcome.items) {
      if (item.kind !== 'record') continue
      if (item.record.type === 'result') return (item.record.data as ValueNode | null) ?? null
      if (item.record.type === 'exception') throw new Error(item.record.message)
    }
    throw new Error(outcome.stderr || 'The relation did not load')
  }

  /** PHP, Laravel, the default connection and APP_ENV, through the runner so the target answers for itself. */
  async projectInfo(projectPath: string, sshSettings?: SshSettings): Promise<ProjectInfo> {
    const code = [
      "$c = config('database.default');",
      '$h = config("database.connections.$c.host");',
      "return ['php' => PHP_VERSION, 'laravel' => app()->version(), 'connection' => (string) $c,",
      '  \'database\' => (string) config("database.connections.$c.database"),',
      "  'environment' => (string) app()->environment(),",
      "  'host' => is_array($h) ? implode(',', $h) : (string) $h];"
    ].join('\n')
    const source = buildRunnerSource(code, {
      mode: 'result',
      captureSql: false,
      captureHttp: false,
      valueLimits: settingsService.get('valueCapture') ?? DEFAULT_VALUE_CAPTURE
    })
    const project = sshSettings ? null : projectService.getProjectByPath(projectPath)
    const timeoutMs = settingsService.get('defaultTimeout') ?? DEFAULT_TIMEOUT_MS
    const outcome = await phpRunner.run({
      runId: `info-${crypto.randomUUID()}`,
      pool: 'database',
      projectPath,
      source,
      dockerSettings: project?.docker,
      sshSettings,
      timeoutMs
    })
    if (outcome.end === 'timeout') throw new Error(`Execution timeout (${timeoutMs / 1000}s)`)
    if (outcome.end === 'spawnError' || outcome.end === 'refused') {
      throw new Error(outcome.error ?? 'Could not start PHP')
    }
    for (const item of outcome.items) {
      if (item.kind !== 'record') continue
      if (item.record.type === 'result') return item.record.data as ProjectInfo
      if (item.record.type === 'exception') throw new Error(item.record.message)
    }
    throw new Error(outcome.stderr.trim() || 'No result')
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
    for (const sessionId of this.sessions.keys()) {
      this.cancelExecution(sessionId)
      this.emit('sessionClosed', sessionId)
    }
    this.sessions.clear()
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

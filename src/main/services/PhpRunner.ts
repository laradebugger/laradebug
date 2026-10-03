import { spawn } from 'child_process'
import type { ChildProcess } from 'child_process'
import { buildTinkerCommand, buildSshTinkerCommand, buildKillCommand } from '../utils/tinkerCommand'
import { validateDockerSettings, validateSshSettings } from '../utils/validateDockerSettings'
import { RecordParser } from '../utils/runnerRecords'
import type { RunnerItem } from '../utils/runnerRecords'
import { logger } from './LoggerService'
import type { DockerSettings, SshSettings } from '../../shared/types'

export type RunPool = 'tinker' | 'database'

export interface RunRequest {
  runId: string
  projectPath: string
  source: string
  // Each pool has its own budget, so database browsing cannot refuse a run
  pool?: RunPool
  dockerSettings?: DockerSettings
  sshSettings?: SshSettings
  enableDebugger?: boolean
  timeoutMs: number
  extraEnv?: NodeJS.ProcessEnv
}

export type RunEnd = 'exited' | 'cancelled' | 'timeout' | 'spawnError' | 'refused'

export interface RunOutcome {
  end: RunEnd
  items: RunnerItem[]
  stderr: string
  exitCode: number | null
  executionTime: number
  error?: string
}

interface RunningProcess {
  process: ChildProcess
  request: RunRequest
  end: RunEnd | null
}

const MAX_CONCURRENT_PER_POOL = 5
const FORCE_KILL_DELAY_MS = 2000

/**
 * Runs the PHP runner for Tinker and the database explorer: one fresh
 * `php artisan tinker --execute` per call, in any execution mode, with a
 * timeout, cancellation that reaches into containers and remote hosts, and
 * stdout split into records.
 */
export class PhpRunner {
  private running = new Map<string, RunningProcess>()

  get runningCount(): number {
    return this.running.size
  }

  private runningIn(pool: RunPool): number {
    let count = 0
    for (const tracked of this.running.values()) {
      if ((tracked.request.pool ?? 'tinker') === pool) count++
    }
    return count
  }

  async run(request: RunRequest): Promise<RunOutcome> {
    const startTime = Date.now()
    if (this.runningIn(request.pool ?? 'tinker') >= MAX_CONCURRENT_PER_POOL) {
      return {
        end: 'refused',
        items: [],
        stderr: '',
        exitCode: null,
        executionTime: 0,
        error: 'Too many concurrent executions. Cancel a running one first.'
      }
    }

    let command: ReturnType<typeof buildTinkerCommand>
    try {
      if (request.sshSettings) {
        validateSshSettings(request.sshSettings)
        command = buildSshTinkerCommand(request.source, request.sshSettings, request.extraEnv, {
          enableDebugger: request.enableDebugger,
          runId: request.runId
        })
      } else {
        validateDockerSettings(request.projectPath, request.dockerSettings)
        command = buildTinkerCommand(
          request.projectPath,
          request.source,
          request.dockerSettings,
          request.extraEnv,
          request.runId
        )
      }
    } catch (error) {
      return {
        end: 'spawnError',
        items: [],
        stderr: '',
        exitCode: null,
        executionTime: 0,
        error: error instanceof Error ? error.message : String(error)
      }
    }

    return new Promise((resolve) => {
      const child = spawn(command.command, command.args, command.options)
      const tracked: RunningProcess = { process: child, request, end: null }
      this.running.set(request.runId, tracked)

      const parser = new RecordParser()
      let stderr = ''
      let settled = false

      const settle = (outcome: Omit<RunOutcome, 'items' | 'stderr' | 'executionTime'>): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        this.running.delete(request.runId)
        resolve({
          ...outcome,
          items: parser.finish(),
          stderr: stderr.trim(),
          executionTime: Date.now() - startTime
        })
      }

      child.stdout?.on('data', (data: Buffer) => parser.push(data.toString()))
      child.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString()
      })
      child.on('error', (error) => {
        settle({ end: 'spawnError', exitCode: null, error: error.message })
      })
      child.on('close', (exitCode) => {
        settle({ end: tracked.end ?? 'exited', exitCode })
      })

      const timer = setTimeout(() => {
        this.stop(tracked, 'timeout')
      }, request.timeoutMs)
    })
  }

  /** Stops a run. Returns false when nothing by that id is running. */
  cancel(runId: string): boolean {
    const tracked = this.running.get(runId)
    if (!tracked) return false
    this.stop(tracked, 'cancelled')
    return true
  }

  private stop(tracked: RunningProcess, end: RunEnd): void {
    if (tracked.end) return
    tracked.end = end

    // The local child is the php process, or just the docker/ssh client
    try {
      tracked.process.kill('SIGTERM')
    } catch {
      /* already gone */
    }
    setTimeout(() => {
      if (this.running.has(tracked.request.runId)) {
        try {
          tracked.process.kill('SIGKILL')
        } catch {
          /* already gone */
        }
      }
    }, FORCE_KILL_DELAY_MS)

    // Reach the php process where it runs
    const kill = buildKillCommand(
      tracked.request.runId,
      tracked.request.projectPath,
      tracked.request.dockerSettings,
      tracked.request.sshSettings
    )
    if (kill) {
      const killer = spawn(kill.command, kill.args, { ...kill.options, stdio: 'ignore' })
      killer.on('error', (error) => {
        logger.debug(`Remote kill for ${tracked.request.runId} failed: ${error.message}`)
      })
    }
  }
}

export const phpRunner = new PhpRunner()

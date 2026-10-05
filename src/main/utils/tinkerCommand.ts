import { SpawnOptions } from 'child_process'
import { getSafeEnvironment } from './safeEnvironment'
import { resolvePhpPath } from './phpResolver'
import type { DockerSettings, SshSettings } from '../../shared/types'
import { isValidDbHost, isValidDbPort } from '../../shared/dbOverrides'

export interface TinkerCommand {
  command: string
  args: string[]
  options: SpawnOptions
}

/** `-d laradebug.run=<id>` is an inert ini setting that makes the process findable with pkill. */
function runIdArgs(runId?: string): string[] {
  return runId ? ['-d', `laradebug.run=${runId}`] : []
}

/** Pattern for pkill -f that matches the marker but not the pkill command line itself. */
export function killPattern(runId: string): string {
  return `laradebug.ru[n]=${runId}`
}

/** -e pairs for the DB overrides inside the container, only when they are safe to hand to docker */
function dbEnvArgs(s: DockerSettings): string[] {
  const out: string[] = []
  if (s.dbHost && isValidDbHost(s.dbHost)) out.push('-e', `DB_HOST=${s.dbHost}`)
  if (s.dbPort && isValidDbPort(s.dbPort)) {
    out.push('-e', `DB_PORT=${s.dbPort}`)
  }
  return out
}

/**
 * Build the command to execute artisan tinker based on execution mode
 */
export function buildTinkerCommand(
  projectPath: string,
  code: string,
  dockerSettings?: DockerSettings,
  extraEnv?: NodeJS.ProcessEnv,
  runId?: string
): TinkerCommand {
  // Build database override environment variables
  const dbEnv: NodeJS.ProcessEnv = {}
  if (dockerSettings?.dbHost) {
    dbEnv.DB_HOST = dockerSettings.dbHost
  }
  if (dockerSettings?.dbPort) {
    dbEnv.DB_PORT = String(dockerSettings.dbPort)
  }

  const baseEnv = {
    ...getSafeEnvironment(),
    ...extraEnv,
    ...dbEnv,
    COLUMNS: '200',
    SEND_DUMPS_TO_RAY: 'false',
    SEND_LOG_CALLS_TO_RAY: 'false'
  }

  const baseOptions: SpawnOptions = {
    cwd: projectPath,
    env: baseEnv
  }

  const artisanArgs = ['artisan', 'tinker', `--execute=${code}`]

  // Default to local execution if no Docker settings
  if (!dockerSettings || dockerSettings.executionMode === 'local') {
    const localPhp = dockerSettings?.localPhpPath?.trim()
    return {
      command: localPhp || resolvePhpPath(),
      args: [...runIdArgs(runId), ...artisanArgs],
      options: baseOptions
    }
  }

  switch (dockerSettings.executionMode) {
    case 'sail':
      return {
        command: './vendor/bin/sail',
        args: ['php', ...runIdArgs(runId), ...artisanArgs],
        options: baseOptions
      }

    case 'docker-compose': {
      const composeFile = dockerSettings.composePath || 'docker-compose.yml'
      const service = dockerSettings.composeService || 'app'
      const phpPath = dockerSettings.phpPath || 'php'
      const workDir = dockerSettings.workDir || '/var/www/html'

      return {
        command: 'docker',
        args: [
          'compose',
          '-f',
          composeFile,
          'exec',
          '-T',
          ...dbEnvArgs(dockerSettings),
          '-w',
          workDir,
          service,
          phpPath,
          ...runIdArgs(runId),
          ...artisanArgs
        ],
        options: baseOptions
      }
    }

    case 'docker': {
      const containerName = dockerSettings.containerName
      if (!containerName) {
        throw new Error('Container name is required for Docker execution mode')
      }

      const phpPath = dockerSettings.phpPath || 'php'
      const workDir = dockerSettings.workDir || '/var/www/html'

      // Plain docker exec has no -T; that flag belongs to docker compose exec
      return {
        command: 'docker',
        args: [
          'exec',
          ...dbEnvArgs(dockerSettings),
          '-w',
          workDir,
          containerName,
          phpPath,
          ...runIdArgs(runId),
          ...artisanArgs
        ],
        options: { env: baseEnv }
      }
    }

    default:
      return {
        command: resolvePhpPath(),
        args: [...runIdArgs(runId), ...artisanArgs],
        options: baseOptions
      }
  }
}

/**
 * Escape a string for safe inclusion inside double quotes in a remote shell command.
 * The code passes through two shells: local spawn() → remote bash via SSH.
 * spawn() handles the local side (separate args), but the remote command is a single
 * string interpreted by the remote shell.
 */
export function escapeForRemoteShell(code: string): string {
  return code.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$').replace(/`/g, '\\`')
}

/**
 * Build SSH args array for connecting to a remote server.
 * Shared between tinker command building and test connection.
 */
export function buildSshArgs(ssh: SshSettings): string[] {
  const args: string[] = ['-T', '-o', 'ConnectTimeout=10', '-o', 'StrictHostKeyChecking=accept-new']

  if (ssh.port && ssh.port !== 22) {
    args.push('-p', String(ssh.port))
  }

  if (ssh.authMethod === 'key' && ssh.keyPath) {
    const expandedKeyPath = ssh.keyPath.replace(/^~/, process.env.HOME || '')
    args.push('-i', expandedKeyPath)
  }

  args.push(`${ssh.user}@${ssh.host}`)

  return args
}

/**
 * Build a TinkerCommand that executes artisan tinker on a remote server via SSH.
 */
export function buildSshTinkerCommand(
  code: string,
  sshSettings: SshSettings,
  extraEnv?: NodeJS.ProcessEnv,
  options?: { enableDebugger?: boolean; runId?: string }
): TinkerCommand {
  const baseEnv = {
    ...getSafeEnvironment(),
    ...extraEnv,
    COLUMNS: '200'
  }

  const remotePath = sshSettings.remotePath
  const phpPath = sshSettings.remotePhpPath || 'php'

  // When debugger tunnel is active, inject env vars so ray()/dumps work on the remote
  const envPrefix = options?.enableDebugger
    ? 'RAY_ENABLED=1 SEND_DUMPS_TO_RAY=true SEND_LOG_CALLS_TO_RAY=true '
    : ''
  const marker = options?.runId ? `-d laradebug.run=${options.runId} ` : ''

  // Build the remote command that runs on the server
  const remoteCmd = `cd ${remotePath} && ${envPrefix}${phpPath} ${marker}artisan tinker --execute="${escapeForRemoteShell(code)}"`

  const args = buildSshArgs(sshSettings)
  args.push(remoteCmd)

  return {
    command: 'ssh',
    args,
    options: { env: baseEnv }
  }
}

/**
 * Command that stops a run where it executes. Local runs are killed through the
 * child process directly, so this returns null for them.
 */
export function buildKillCommand(
  runId: string,
  projectPath: string,
  dockerSettings?: DockerSettings,
  sshSettings?: SshSettings
): TinkerCommand | null {
  const pkill = ['pkill', '-f', killPattern(runId)]
  const env = getSafeEnvironment()

  if (sshSettings) {
    const args = buildSshArgs(sshSettings)
    args.push(`pkill -f "${killPattern(runId)}"`)
    return { command: 'ssh', args, options: { env } }
  }

  if (!dockerSettings || dockerSettings.executionMode === 'local') {
    return null
  }

  switch (dockerSettings.executionMode) {
    case 'sail':
      return {
        command: 'docker',
        args: ['compose', 'exec', '-T', dockerSettings.composeService || 'laravel.test', ...pkill],
        options: { cwd: projectPath, env }
      }
    case 'docker-compose':
      return {
        command: 'docker',
        args: [
          'compose',
          '-f',
          dockerSettings.composePath || 'docker-compose.yml',
          'exec',
          '-T',
          dockerSettings.composeService || 'app',
          ...pkill
        ],
        options: { cwd: projectPath, env }
      }
    case 'docker':
      if (!dockerSettings.containerName) return null
      return {
        command: 'docker',
        args: ['exec', dockerSettings.containerName, ...pkill],
        options: { env }
      }
    default:
      return null
  }
}

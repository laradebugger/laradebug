import { SpawnOptions } from 'child_process'
import { getSafeEnvironment } from './safeEnvironment'
import { resolvePhpPath } from './phpResolver'
import type { DockerSettings, SshSettings } from '../../shared/types'

export interface TinkerCommand {
  command: string
  args: string[]
  options: SpawnOptions
}

/**
 * Build the command to execute artisan tinker based on execution mode
 */
export function buildTinkerCommand(
  projectPath: string,
  code: string,
  dockerSettings?: DockerSettings,
  extraEnv?: NodeJS.ProcessEnv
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

  // Default to local execution if no Docker settings
  if (!dockerSettings || dockerSettings.executionMode === 'local') {
    const localPhp = dockerSettings?.localPhpPath?.trim()
    return {
      command: localPhp || resolvePhpPath(),
      args: ['artisan', 'tinker', `--execute=${code}`],
      options: baseOptions
    }
  }

  switch (dockerSettings.executionMode) {
    case 'sail':
      return {
        command: './vendor/bin/sail',
        args: ['artisan', 'tinker', `--execute=${code}`],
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
          '-w',
          workDir,
          service,
          phpPath,
          'artisan',
          'tinker',
          `--execute=${code}`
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

      return {
        command: 'docker',
        args: [
          'exec',
          '-T',
          '-w',
          workDir,
          containerName,
          phpPath,
          'artisan',
          'tinker',
          `--execute=${code}`
        ],
        options: { env: baseEnv }
      }
    }

    default:
      return {
        command: resolvePhpPath(),
        args: ['artisan', 'tinker', `--execute=${code}`],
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
  return code
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/`/g, '\\`')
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
  options?: { enableDebugger?: boolean }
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

  // Build the remote command that runs on the server
  const remoteCmd = `cd ${remotePath} && ${envPrefix}${phpPath} artisan tinker --execute="${escapeForRemoteShell(code)}"`

  const args = buildSshArgs(sshSettings)
  args.push(remoteCmd)

  return {
    command: 'ssh',
    args,
    options: { env: baseEnv }
  }
}

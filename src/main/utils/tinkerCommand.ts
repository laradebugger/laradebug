import { SpawnOptions } from 'child_process'
import { getSafeEnvironment } from './safeEnvironment'
import { resolvePhpPath } from './phpResolver'
import type { DockerSettings } from '../../shared/types'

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
    return {
      command: resolvePhpPath(),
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

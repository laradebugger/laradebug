import * as path from 'path'
import type { DockerSettings, SshSettings } from '../../shared/types'

/**
 * Validate Docker settings for security
 * - Prevents path traversal for compose files
 * - Validates container/service names to prevent injection
 */
export function validateDockerSettings(projectPath: string, settings?: DockerSettings): void {
  if (!settings) {
    return
  }

  if (settings.executionMode === 'local') {
    if (settings.localPhpPath && /[;&|`$\n\r]/.test(settings.localPhpPath)) {
      throw new Error('Invalid local PHP path: contains forbidden characters')
    }
    return
  }

  // Pattern for valid Docker names: alphanumeric, dots, hyphens, underscores
  // Must start with alphanumeric
  const namePattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/

  // Validate composePath stays within project directory
  if (settings.composePath) {
    const fullPath = path.resolve(projectPath, settings.composePath)
    const relative = path.relative(projectPath, fullPath)
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('Compose file path must be within project directory')
    }
  }

  // Validate container name
  if (settings.containerName && !namePattern.test(settings.containerName)) {
    throw new Error(
      'Invalid container name: must be alphanumeric with dots, hyphens, or underscores'
    )
  }

  // Validate service name
  if (settings.composeService && !namePattern.test(settings.composeService)) {
    throw new Error('Invalid service name: must be alphanumeric with dots, hyphens, or underscores')
  }

  // Validate PHP path (basic check - no shell metacharacters)
  if (settings.phpPath && /[;&|`$]/.test(settings.phpPath)) {
    throw new Error('Invalid PHP path: contains forbidden characters')
  }

  // Validate work directory (basic check - must be absolute path)
  if (settings.workDir && !settings.workDir.startsWith('/')) {
    throw new Error('Invalid work directory: must be an absolute path')
  }
}

/**
 * Validate SSH settings for security
 * - Validates hostname/alias format
 * - Validates username characters
 * - Validates remote path is absolute and safe
 * - Validates key path has no shell metacharacters
 */
export function validateSshSettings(settings: SshSettings): void {
  // Forbidden shell metacharacters for all string fields
  const shellMetachars = /[;&|`$\n\r]/

  // Validate host (hostname, IP, or SSH config alias)
  if (!settings.host || !settings.host.trim()) {
    throw new Error('SSH host is required')
  }
  const hostPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/
  if (!hostPattern.test(settings.host)) {
    throw new Error('Invalid SSH host: must be alphanumeric with dots, hyphens, or underscores')
  }

  // Validate username
  if (!settings.user || !settings.user.trim()) {
    throw new Error('SSH username is required')
  }
  if (shellMetachars.test(settings.user)) {
    throw new Error('Invalid SSH username: contains forbidden characters')
  }

  // Validate port
  if (settings.port !== undefined && settings.port !== null) {
    if (!Number.isInteger(settings.port) || settings.port < 1 || settings.port > 65535) {
      throw new Error('Invalid SSH port: must be between 1 and 65535')
    }
  }

  // Validate remote path
  if (!settings.remotePath || !settings.remotePath.trim()) {
    throw new Error('Remote project path is required')
  }
  if (!settings.remotePath.startsWith('/')) {
    throw new Error('Remote project path must be an absolute path')
  }
  if (shellMetachars.test(settings.remotePath)) {
    throw new Error('Remote project path contains forbidden characters')
  }

  // Validate key path if provided
  if (settings.authMethod === 'key') {
    if (!settings.keyPath || !settings.keyPath.trim()) {
      throw new Error('SSH key path is required when using key authentication')
    }
    const expandedKeyPath = settings.keyPath.replace(/^~/, process.env.HOME || '')
    if (shellMetachars.test(expandedKeyPath)) {
      throw new Error('SSH key path contains forbidden characters')
    }
  }

  // Validate remote PHP path if provided
  if (settings.remotePhpPath && shellMetachars.test(settings.remotePhpPath)) {
    throw new Error('Remote PHP path contains forbidden characters')
  }
}

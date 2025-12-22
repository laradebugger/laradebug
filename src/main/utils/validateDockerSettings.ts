import * as path from 'path'
import type { DockerSettings } from '../../shared/types'

/**
 * Validate Docker settings for security
 * - Prevents path traversal for compose files
 * - Validates container/service names to prevent injection
 */
export function validateDockerSettings(projectPath: string, settings?: DockerSettings): void {
  if (!settings || settings.executionMode === 'local') {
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

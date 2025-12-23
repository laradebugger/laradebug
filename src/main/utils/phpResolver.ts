import { execSync } from 'child_process'
import { existsSync } from 'fs'

let cachedPhpPath: string | null = null

/**
 * Find the PHP binary by querying the user's login shell.
 * This ensures we find PHP even if it's installed via Herd, MAMP, or custom locations.
 */
export function resolvePhpPath(): string {
  if (cachedPhpPath) {
    return cachedPhpPath
  }

  // Try to find PHP using a login shell (sources user's .zshrc/.bash_profile)
  if (process.platform === 'darwin') {
    try {
      // Use login shell to get the user's full environment
      const shell = process.env.SHELL || '/bin/zsh'
      const result = execSync(`${shell} -l -c 'which php'`, {
        encoding: 'utf-8',
        timeout: 5000,
        stdio: ['pipe', 'pipe', 'pipe']
      }).trim()

      if (result && existsSync(result)) {
        cachedPhpPath = result
        return cachedPhpPath
      }
    } catch {
      // Fall through to fallback paths
    }
  }

  // Fallback: check common PHP locations directly
  const home = process.env.HOME || ''
  const fallbackPaths = [
    // Laravel Herd
    `${home}/Library/Application Support/Herd/bin/php`,
    // Homebrew Apple Silicon
    '/opt/homebrew/bin/php',
    '/opt/homebrew/opt/php/bin/php',
    // Homebrew Intel
    '/usr/local/bin/php',
    '/usr/local/opt/php/bin/php',
    // MacPorts
    '/opt/local/bin/php',
    // MAMP
    '/Applications/MAMP/bin/php/php8.3/bin/php',
    '/Applications/MAMP/bin/php/php8.2/bin/php',
    '/Applications/MAMP/bin/php/php8.1/bin/php',
    // System PHP (usually outdated)
    '/usr/bin/php'
  ]

  for (const path of fallbackPaths) {
    if (existsSync(path)) {
      cachedPhpPath = path
      return cachedPhpPath
    }
  }

  // Last resort: just return 'php' and hope PATH is set
  cachedPhpPath = 'php'
  return cachedPhpPath
}

/**
 * Clear the cached PHP path (useful for testing or if user changes PHP installation)
 */
export function clearPhpCache(): void {
  cachedPhpPath = null
}

/**
 * Get the cached PHP path without resolving (returns null if not yet resolved)
 */
export function getCachedPhpPath(): string | null {
  return cachedPhpPath
}

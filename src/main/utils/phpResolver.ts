import { spawn } from 'child_process'
import { existsSync } from 'fs'

let cachedPhpPath: string | null = null
let initPromise: Promise<void> | null = null

/**
 * Asynchronously resolve the PHP binary path without blocking the main thread.
 * Call this during app startup (app.whenReady). Uses async spawn instead of execSync.
 */
export async function initPhpPath(): Promise<void> {
  if (cachedPhpPath) return
  if (initPromise) return initPromise

  initPromise = (async () => {
    // Try to find PHP using a login shell (sources user's .zshrc/.bash_profile)
    if (process.platform === 'darwin') {
      try {
        const shell = process.env.SHELL || '/bin/zsh'
        const result = await new Promise<string>((resolve, reject) => {
          let stdout = ''
          const proc = spawn(shell, ['-l', '-c', 'which php'], {
            stdio: ['pipe', 'pipe', 'pipe'],
            timeout: 5000
          })
          proc.stdout?.on('data', (data) => {
            stdout += data.toString()
          })
          proc.on('close', (code) => {
            if (code === 0 && stdout.trim()) {
              resolve(stdout.trim())
            } else {
              reject(new Error(`Exit code ${code}`))
            }
          })
          proc.on('error', reject)
          // Safety timeout in case spawn timeout doesn't fire
          setTimeout(() => reject(new Error('timeout')), 6000)
        })

        if (result && existsSync(result)) {
          cachedPhpPath = result
          return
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
        return
      }
    }

    // Last resort
    cachedPhpPath = 'php'
  })()

  return initPromise
}

/**
 * Get the resolved PHP path synchronously. Returns cached result or 'php' fallback.
 * Call initPhpPath() during app startup so this returns the correct path.
 */
export function resolvePhpPath(): string {
  return cachedPhpPath || 'php'
}

/**
 * Clear the cached PHP path (useful for testing or if user changes PHP installation)
 */
export function clearPhpCache(): void {
  cachedPhpPath = null
  initPromise = null
}

/**
 * Get the cached PHP path without resolving (returns null if not yet resolved)
 */
export function getCachedPhpPath(): string | null {
  return cachedPhpPath
}

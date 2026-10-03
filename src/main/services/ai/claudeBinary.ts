import { execFile } from 'child_process'
import { promisify } from 'util'
import { existsSync, readdirSync } from 'fs'
import { homedir } from 'os'
import { join } from 'path'
import { logger } from '../LoggerService'

const execFileAsync = promisify(execFile)

export const CLAUDE_PATH_PATTERN = /^[A-Za-z0-9/._~+-]+$/

let resolved: string | null = null

/** Apps launched from the Dock do not see the shell PATH, so look where installers put it. */
export function resolveClaudeBinary(): string | null {
  if (resolved) return resolved
  const home = homedir()
  const candidates = [
    join(home, '.local', 'bin', 'claude'),
    '/usr/local/bin/claude',
    '/opt/homebrew/bin/claude',
    '/usr/local/opt/node/bin/claude',
    join(home, '.cargo', 'bin', 'claude')
  ]
  try {
    for (const dir of readdirSync(join(home, '.nvm', 'versions', 'node')).reverse()) {
      candidates.push(join(home, '.nvm', 'versions', 'node', dir, 'bin', 'claude'))
    }
  } catch {
    // no nvm
  }
  resolved = candidates.find((c) => existsSync(c)) ?? null
  return resolved
}

/** `claude auth status` prints JSON with `loggedIn`; older builds printed prose. */
export function parseAuthStatus(stdout: string): boolean | null {
  try {
    const parsed = JSON.parse(stdout)
    return typeof parsed?.loggedIn === 'boolean' ? parsed.loggedIn : null
  } catch {
    return null
  }
}

export async function checkClaudeCodeStatus(): Promise<{
  installed: boolean
  authenticated: boolean
  binaryPath?: string
}> {
  const claudePath = resolveClaudeBinary()
  if (!claudePath) return { installed: false, authenticated: false }
  try {
    await execFileAsync(claudePath, ['--version'], { timeout: 5000 })
  } catch {
    return { installed: false, authenticated: false }
  }
  try {
    const { stdout } = await execFileAsync(claudePath, ['auth', 'status'], { timeout: 5000 })
    const loggedIn = parseAuthStatus(stdout)
    const authenticated = loggedIn ?? !stdout.toLowerCase().includes('not logged in')
    return { installed: true, authenticated, binaryPath: claudePath }
  } catch (error) {
    logger.debug('claude auth status failed', error)
    return { installed: true, authenticated: true, binaryPath: claudePath }
  }
}

/** Opens Terminal with `claude auth login`; the path is checked, nothing else goes in. */
export async function openClaudeLogin(): Promise<{ opened: boolean; command: string }> {
  const claudePath = resolveClaudeBinary() ?? 'claude'
  const command = `${claudePath} auth login`
  if (process.platform !== 'darwin' || !CLAUDE_PATH_PATTERN.test(claudePath)) {
    return { opened: false, command }
  }
  try {
    await execFileAsync('osascript', [
      '-e',
      `tell application "Terminal" to do script "${command}"`,
      '-e',
      'tell application "Terminal" to activate'
    ])
    return { opened: true, command }
  } catch (error) {
    logger.warn('Could not open Terminal for claude auth login', error)
    return { opened: false, command }
  }
}

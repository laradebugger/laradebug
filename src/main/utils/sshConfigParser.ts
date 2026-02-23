import { readFile } from 'fs/promises'
import { existsSync } from 'fs'
import { join } from 'path'

export interface SshConfigHost {
  name: string
  hostname?: string
  user?: string
  port?: number
  identityFile?: string
}

/**
 * Parse the contents of an SSH config file into a list of host entries.
 * Skips wildcard hosts (e.g. Host *) and handles case-insensitive keywords.
 */
export function parseSshConfig(content: string): SshConfigHost[] {
  const hosts: SshConfigHost[] = []
  let current: SshConfigHost | null = null

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim()

    // Skip empty lines and comments
    if (!line || line.startsWith('#')) continue

    // Match "Key Value" or "Key=Value" patterns
    const match = line.match(/^(\S+)\s*[=\s]\s*(.+)$/)
    if (!match) continue

    const [, keyword, value] = match
    const key = keyword.toLowerCase()

    if (key === 'host') {
      // Skip wildcard entries
      if (value.includes('*') || value.includes('?')) {
        current = null
        continue
      }
      current = { name: value.trim() }
      hosts.push(current)
    } else if (current) {
      switch (key) {
        case 'hostname':
          current.hostname = value.trim()
          break
        case 'user':
          current.user = value.trim()
          break
        case 'port':
          current.port = parseInt(value.trim(), 10) || undefined
          break
        case 'identityfile':
          current.identityFile = value.trim()
          break
      }
    }
  }

  return hosts
}

/**
 * Read and parse ~/.ssh/config. Returns an empty array if the file doesn't exist.
 */
export async function readSshConfig(): Promise<SshConfigHost[]> {
  const home = process.env.HOME || ''
  const configPath = join(home, '.ssh', 'config')

  if (!existsSync(configPath)) {
    return []
  }

  try {
    const content = await readFile(configPath, 'utf-8')
    return parseSshConfig(content)
  } catch {
    return []
  }
}

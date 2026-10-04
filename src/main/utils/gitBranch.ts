import { promises as fs } from 'fs'
import { join, isAbsolute, resolve } from 'path'

/**
 * The checked-out branch of a project, read from `.git/HEAD` — no git process. A `.git` file
 * (a worktree or submodule) is followed one hop. Anything unexpected is null, never an error.
 */
export async function gitBranch(projectPath: string): Promise<string | null> {
  try {
    let gitDir = join(projectPath, '.git')
    const stat = await fs.stat(gitDir)
    if (stat.isFile()) {
      const pointer = (await fs.readFile(gitDir, 'utf8')).trim()
      const m = /^gitdir:\s*(.+)$/.exec(pointer)
      if (!m) return null
      gitDir = isAbsolute(m[1]) ? m[1] : resolve(projectPath, m[1])
    }
    const head = (await fs.readFile(join(gitDir, 'HEAD'), 'utf8')).trim()
    const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(head)
    if (ref) return ref[1]
    if (/^[0-9a-f]{40}$/.test(head)) return head.slice(0, 7)
    return null
  } catch {
    return null
  }
}

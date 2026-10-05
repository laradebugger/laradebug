import { execFile } from 'child_process'

/**
 * The checked-out branch of a folder, without a shell and without the watcher git:initialize
 * starts; null when it is not a repo, git is missing or it takes over 2 s
 */
export function readBranch(projectPath: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        'git',
        ['rev-parse', '--abbrev-ref', 'HEAD'],
        { cwd: projectPath, timeout: 2000, shell: false },
        (err, stdout) => {
          const branch = String(stdout ?? '').trim()
          resolve(err || !branch ? null : branch)
        }
      )
    } catch {
      resolve(null)
    }
  })
}

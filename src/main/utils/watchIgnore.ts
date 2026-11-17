import { relative, sep } from 'path'

/** Folder names skipped wherever they appear */
const IGNORED_DIRS = new Set(['node_modules', 'vendor', '.git', '.idea', '.vscode'])
/** Folder paths skipped wherever they appear (two segments) */
const IGNORED_PAIRS = ['storage/framework', 'storage/logs', 'bootstrap/cache']

/**
 * What the project watcher skips. chokidar 4 and later no longer read globs, so this is a function
 * on the path. Only the part inside the project is judged, so a project that itself lives in a
 * folder called `vendor` is still watched.
 */
export function isIgnoredByWatcher(projectPath: string, path: string): boolean {
  const rel = relative(projectPath, path)
  if (!rel || rel.startsWith('..')) return false
  const parts = rel.split(sep)
  if (parts[parts.length - 1].endsWith('.log')) return true
  if (parts.some((p) => IGNORED_DIRS.has(p))) return true
  const joined = '/' + parts.join('/') + '/'
  return IGNORED_PAIRS.some((pair) => joined.includes('/' + pair + '/'))
}

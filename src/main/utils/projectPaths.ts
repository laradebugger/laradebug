import { isAbsolute, normalize, relative, sep } from 'path'

/**
 * Path checks for IPC handlers: main never trusts a path from the renderer. Both compare paths as
 * written (normalized), not where symlinks lead, so a Composer path repository symlinked into
 * vendor/ still opens; the renderer has no way to create a symlink.
 */

interface KnownProject {
  path: string
}

function plainAbsolute(p: unknown): string {
  if (typeof p !== 'string' || p === '' || p.includes('\0') || !isAbsolute(p)) {
    throw new Error('Expected an absolute path')
  }
  return normalize(p)
}

function inside(root: string, p: string): boolean {
  const rel = relative(normalize(root), p)
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel))
}

/** The path is a known project's folder or sits under one (files, folders, search roots). */
export function assertWithinProject(p: unknown, projects: KnownProject[]): void {
  const path = plainAbsolute(p)
  if (!projects.some((project) => inside(project.path, path))) {
    throw new Error('File path must be within a project directory')
  }
}

/** The path is exactly a known project's folder (anything that runs PHP, git or a watcher there). */
export function assertProjectRoot(p: unknown, projects: KnownProject[]): void {
  const path = plainAbsolute(p)
  if (!projects.some((project) => relative(normalize(project.path), path) === '')) {
    throw new Error('Not a known project folder')
  }
}

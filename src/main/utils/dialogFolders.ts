import { basename, dirname, isAbsolute, join } from 'path'

/**
 * Where each file dialog opens. Since Electron 43 a dialog without `defaultPath` opens in
 * Downloads and macOS no longer remembers the last folder, so main remembers it per dialog for the
 * session. A path from the page never decides the folder: a suggested name keeps only its last part.
 */
export type DialogKind = 'project' | 'sshKey' | 'attach' | 'save'

export interface DialogFolderEnv {
  home: string
  downloads: string
  isDirectory: (path: string) => boolean
  /** The folder of the project opened last, if any */
  recentProjectPath: () => string | null
}

export interface DialogFolders {
  /** The folder a dialog of this kind opens in */
  startIn(kind: DialogKind): string
  /** `defaultPath` for the dialog: the start folder, plus the suggested file name for a save */
  defaultPath(kind: DialogKind, suggestedName?: string): string
  /** Record what the user picked (a folder for `project`, else a file) */
  remember(kind: DialogKind, picked: string): void
}

export function createDialogFolders(env: DialogFolderEnv): DialogFolders {
  const last = new Map<DialogKind, string>()

  const existing = (path: string | null | undefined): string | null =>
    path && env.isDirectory(path) ? path : null

  function fallback(kind: DialogKind): string {
    switch (kind) {
      case 'project': {
        const recent = env.recentProjectPath()
        return existing(recent ? dirname(recent) : null) ?? env.home
      }
      case 'sshKey':
        return existing(join(env.home, '.ssh')) ?? env.home
      case 'save':
        return existing(env.downloads) ?? env.home
      case 'attach':
        return env.home
    }
  }

  function startIn(kind: DialogKind): string {
    return existing(last.get(kind)) ?? fallback(kind)
  }

  return {
    startIn,
    defaultPath(kind, suggestedName) {
      const folder = startIn(kind)
      const name = suggestedName ? basename(suggestedName) : ''
      if (!name || name === '.' || name === '..' || name.includes('\0')) return folder
      return join(folder, name)
    },
    remember(kind, picked) {
      if (!picked || !isAbsolute(picked) || picked.includes('\0')) return
      // A chosen project's parent, so the next pick shows its siblings; a file's own folder
      last.set(kind, dirname(picked))
    }
  }
}

import { describe, it, expect } from 'vitest'
import { createDialogFolders, type DialogFolderEnv } from '../dialogFolders'

const HOME = '/Users/dev'

function env(existing: string[], recentProject?: string): DialogFolderEnv {
  const dirs = new Set(existing)
  return {
    home: HOME,
    downloads: `${HOME}/Downloads`,
    isDirectory: (p) => dirs.has(p),
    recentProjectPath: () => recentProject ?? null
  }
}

describe('dialogFolders', () => {
  describe('with nothing remembered', () => {
    it('opens the project picker next to the most recent project', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Sites`], `${HOME}/Sites/shop`))
      expect(f.startIn('project')).toBe(`${HOME}/Sites`)
    })

    it('opens the project picker in home when there is no project yet', () => {
      const f = createDialogFolders(env([HOME]))
      expect(f.startIn('project')).toBe(HOME)
    })

    it('opens the project picker in home when the latest project folder is gone', () => {
      const f = createDialogFolders(env([HOME], `${HOME}/Gone/shop`))
      expect(f.startIn('project')).toBe(HOME)
    })

    it('opens the SSH key picker in ~/.ssh, or home without one', () => {
      expect(createDialogFolders(env([HOME, `${HOME}/.ssh`])).startIn('sshKey')).toBe(
        `${HOME}/.ssh`
      )
      expect(createDialogFolders(env([HOME])).startIn('sshKey')).toBe(HOME)
    })

    it('opens attachments in home, never Downloads by default', () => {
      expect(createDialogFolders(env([HOME, `${HOME}/Downloads`])).startIn('attach')).toBe(HOME)
    })

    it('saves exports to Downloads', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Downloads`]))
      expect(f.startIn('save')).toBe(`${HOME}/Downloads`)
    })

    it('saves to home when there is no Downloads folder', () => {
      expect(createDialogFolders(env([HOME])).startIn('save')).toBe(HOME)
    })
  })

  describe('after a choice', () => {
    it('remembers the parent of a chosen project folder, so the next pick shows its siblings', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Code`, `${HOME}/Code/api`]))
      f.remember('project', `${HOME}/Code/api`)
      expect(f.startIn('project')).toBe(`${HOME}/Code`)
    })

    it('remembers the folder of a chosen file', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/logs`]))
      f.remember('attach', `${HOME}/logs/laravel.log`)
      expect(f.startIn('attach')).toBe(`${HOME}/logs`)
    })

    it('keeps each dialog to its own folder', () => {
      const f = createDialogFolders(
        env([HOME, `${HOME}/logs`, `${HOME}/Downloads`, `${HOME}/.ssh`])
      )
      f.remember('attach', `${HOME}/logs/a.log`)
      expect(f.startIn('save')).toBe(`${HOME}/Downloads`)
      expect(f.startIn('sshKey')).toBe(`${HOME}/.ssh`)
    })

    it('falls back when the remembered folder was deleted since', () => {
      const dirs = new Set([HOME, `${HOME}/tmp`, `${HOME}/Downloads`])
      const f = createDialogFolders({ ...env([]), isDirectory: (p) => dirs.has(p) })
      f.remember('save', `${HOME}/tmp/out.csv`)
      dirs.delete(`${HOME}/tmp`)
      expect(f.startIn('save')).toBe(`${HOME}/Downloads`)
    })

    it('ignores what is not an absolute path', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Downloads`]))
      f.remember('save', 'relative/out.csv')
      f.remember('save', '')
      expect(f.startIn('save')).toBe(`${HOME}/Downloads`)
    })
  })

  describe('defaultPath', () => {
    it('is the start folder for a picker', () => {
      const f = createDialogFolders(env([HOME]))
      expect(f.defaultPath('attach')).toBe(HOME)
    })

    it('puts a suggested file name in the start folder', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Downloads`]))
      expect(f.defaultPath('save', 'export.csv')).toBe(`${HOME}/Downloads/export.csv`)
    })

    it('keeps only the name of a suggestion that carries folders, so the page cannot pick the folder', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Downloads`]))
      expect(f.defaultPath('save', '../../etc/export.csv')).toBe(`${HOME}/Downloads/export.csv`)
      expect(f.defaultPath('save', '/etc/passwd')).toBe(`${HOME}/Downloads/passwd`)
    })

    it('uses the start folder alone for an empty or odd suggestion', () => {
      const f = createDialogFolders(env([HOME, `${HOME}/Downloads`]))
      expect(f.defaultPath('save', '')).toBe(`${HOME}/Downloads`)
      expect(f.defaultPath('save', '..')).toBe(`${HOME}/Downloads`)
      expect(f.defaultPath('save', 'a\0b.csv')).toBe(`${HOME}/Downloads`)
    })
  })
})

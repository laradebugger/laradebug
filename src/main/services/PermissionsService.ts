import { app, shell } from 'electron'
import { promises as fs } from 'fs'
import { logger } from './LoggerService'
import { settingsService } from './SettingsService'
import type { ProtectedFolder, FolderAccessStatus } from '../../shared/types'

const FOLDERS: ProtectedFolder[] = ['documents', 'downloads', 'desktop', 'pictures']

function isDarwin(): boolean {
  return process.platform === 'darwin'
}

function pathFor(folder: ProtectedFolder): string {
  switch (folder) {
    case 'documents':
      return app.getPath('documents')
    case 'downloads':
      return app.getPath('downloads')
    case 'desktop':
      return app.getPath('desktop')
    case 'pictures':
      return app.getPath('pictures')
  }
}

export class PermissionsService {
  getProtectedPaths(): Record<ProtectedFolder, string> {
    return {
      documents: pathFor('documents'),
      downloads: pathFor('downloads'),
      desktop: pathFor('desktop'),
      pictures: pathFor('pictures')
    }
  }

  getCachedStatus(): Record<ProtectedFolder, FolderAccessStatus> {
    if (!isDarwin()) {
      return {
        documents: 'granted',
        downloads: 'granted',
        desktop: 'granted',
        pictures: 'granted'
      }
    }
    const ai = settingsService.get('ai')
    return ai.claudeCodePermissions.status
  }

  /**
   * Attempts to read the target protected folder. On first call this triggers
   * the native macOS TCC prompt; on subsequent calls it resolves without a
   * prompt because the user's previous decision is cached by the OS.
   *
   * Resolves to 'granted' when the read succeeds, 'denied' when the OS blocks
   * access (EPERM / EACCES / ENOENT-after-deny). Persists the result to
   * settings so the renderer can render status chips without re-probing.
   */
  async requestFolderAccess(folder: ProtectedFolder): Promise<FolderAccessStatus> {
    if (!isDarwin()) return 'granted'

    const targetPath = pathFor(folder)
    let status: FolderAccessStatus
    try {
      await fs.readdir(targetPath)
      status = 'granted'
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      logger.info(`TCC probe for ${folder} at ${targetPath} failed: ${code}`)
      status = 'denied'
    }

    const ai = settingsService.get('ai')
    settingsService.update({
      ai: {
        ...ai,
        claudeCodePermissions: {
          ...ai.claudeCodePermissions,
          status: {
            ...ai.claudeCodePermissions.status,
            [folder]: status
          }
        }
      }
    })

    return status
  }

  markModalShown(): void {
    const ai = settingsService.get('ai')
    if (ai.claudeCodePermissions.modalShown) return
    settingsService.update({
      ai: {
        ...ai,
        claudeCodePermissions: {
          ...ai.claudeCodePermissions,
          modalShown: true
        }
      }
    })
  }

  /**
   * Opens the macOS System Settings pane for Files & Folders so the user can
   * reverse a previous denial. No-op on other platforms.
   */
  async openPrivacySettings(): Promise<void> {
    if (!isDarwin()) return
    await shell.openExternal(
      'x-apple.systempreferences:com.apple.preference.security?Privacy_FilesAndFolders'
    )
  }

  listFolders(): ProtectedFolder[] {
    return [...FOLDERS]
  }
}

export const permissionsService = new PermissionsService()

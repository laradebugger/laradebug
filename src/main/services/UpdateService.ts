import { autoUpdater, UpdateInfo, ProgressInfo } from 'electron-updater'
import { app, BrowserWindow } from 'electron'
import { logger } from './LoggerService'
import { loadReleaseNotes } from './releaseList'
import type { ReleaseNotes } from '../../shared/types'

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'not-available' | 'downloading' | 'downloaded' | 'error'
  info?: UpdateInfo
  progress?: ProgressInfo
  error?: string
  /** The notes of every release this update brings, newest first (filled in after `available`) */
  releases?: ReleaseNotes[]
}

class UpdateService {
  private status: UpdateStatus = { state: 'idle' }
  private mainWindow: BrowserWindow | null = null

  constructor() {
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = true

    // GitHub token for private repo access (read-only, scoped to this repo only)
    // Generate at: https://github.com/settings/tokens?type=beta
    // Required permissions: Contents: Read-only
    process.env.GH_TOKEN = process.env.GH_TOKEN || 'github_pat_REMOVED'

    autoUpdater.on('checking-for-update', () => {
      this.setStatus({ state: 'checking', info: undefined, progress: undefined, error: undefined })
    })

    autoUpdater.on('update-available', (info: UpdateInfo) => {
      logger.info('Update available:', info.version)
      this.setStatus({
        state: 'available',
        info,
        progress: undefined,
        error: undefined,
        releases: undefined
      })
      // The notes of every version in between come a moment later; the update never waits on them
      void loadReleaseNotes({
        current: app.getVersion(),
        offered: info,
        token: process.env.GH_TOKEN
      }).then((releases) => {
        // Only for the offer that asked: a newer offer or a new check makes this answer stale
        const live = ['available', 'downloading', 'downloaded'].includes(this.status.state)
        if (live && this.status.info?.version === info.version) this.setStatus({ releases })
      })
    })

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      logger.info('No update available, current version is latest')
      this.setStatus({ state: 'not-available', info, progress: undefined, error: undefined })
    })

    autoUpdater.on('download-progress', (progress: ProgressInfo) => {
      this.setStatus({ state: 'downloading', progress })
    })

    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      logger.info('Update downloaded:', info.version)
      this.setStatus({ state: 'downloaded', info, progress: undefined, error: undefined })
    })

    autoUpdater.on('error', (error: Error) => {
      // Silently ignore "no releases" errors (404) - this is expected for new apps
      if (error.message.includes('404') || error.message.includes('No published versions')) {
        logger.debug('No releases found yet, skipping update check')
        this.setStatus({ state: 'not-available' })
        return
      }
      logger.error('Auto-updater error:', error.message)
      this.setStatus({ state: 'error', error: error.message })
    })
  }

  setMainWindow(window: BrowserWindow): void {
    this.mainWindow = window

    // Check for updates after a short delay (let the app fully load first)
    setTimeout(() => {
      this.checkForUpdates().catch((err) => {
        logger.error('Auto update check failed:', err)
      })
    }, 5000) // 5 second delay
  }

  private setStatus(status: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...status } as UpdateStatus
    this.mainWindow?.webContents.send('update:status', this.status)
  }

  getStatus(): UpdateStatus {
    return this.status
  }

  async checkForUpdates(): Promise<UpdateStatus> {
    try {
      await autoUpdater.checkForUpdates()
      return this.status
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      this.setStatus({ state: 'error', error: message })
      return this.status
    }
  }

  async downloadUpdate(): Promise<void> {
    if (this.status.state !== 'available') {
      throw new Error('No update available to download')
    }
    this.setStatus({ state: 'downloading' })
    await autoUpdater.downloadUpdate()
  }

  quitAndInstall(): void {
    if (this.status.state !== 'downloaded') {
      throw new Error('No update downloaded to install')
    }
    autoUpdater.quitAndInstall()
  }
}

export const updateService = new UpdateService()

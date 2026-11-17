import { EventEmitter } from 'events'
import * as chokidar from 'chokidar'
import { isIgnoredByWatcher } from '../utils/watchIgnore'
import { logger } from './LoggerService'
import type { FileWatchEvent, FileWatchEventType } from '../../shared/types'

// Directories to always ignore (performance)

export class FileWatcherService extends EventEmitter {
  private watchers: Map<string, chokidar.FSWatcher> = new Map()
  private debounceTimers: Map<string, NodeJS.Timeout> = new Map()
  private readonly DEBOUNCE_MS = 100

  /**
   * Start watching a project directory
   */
  async startWatching(projectPath: string): Promise<{ success: boolean; error?: string }> {
    // Stop existing watcher for this project
    if (this.watchers.has(projectPath)) {
      await this.stopWatching(projectPath)
    }

    return new Promise((resolve) => {
      try {
        const watcher = chokidar.watch(projectPath, {
          // chokidar 4+ reads no globs: a function on the path (utils/watchIgnore.ts)
          ignored: (path: string) => isIgnoredByWatcher(projectPath, path),
          persistent: true,
          ignoreInitial: true, // Don't emit events for existing files
          awaitWriteFinish: {
            stabilityThreshold: 100,
            pollInterval: 50
          },
          depth: 99 // Watch deeply nested directories
        })

        watcher.on('ready', () => {
          logger.info(`FileWatcher started for: ${projectPath}`)
          resolve({ success: true })
        })

        watcher.on('error', (err) => {
          logger.error('FileWatcher error:', err)
          this.emit('error', projectPath, err instanceof Error ? err.message : String(err))
        })

        // Handle file events with debouncing
        const handleEvent = (type: FileWatchEventType, filePath: string): void => {
          this.debouncedEmit(projectPath, {
            type,
            path: filePath,
            isDirectory: type === 'addDir' || type === 'unlinkDir'
          })
        }

        watcher.on('add', (p) => handleEvent('add', p))
        watcher.on('addDir', (p) => handleEvent('addDir', p))
        watcher.on('change', (p) => handleEvent('change', p))
        watcher.on('unlink', (p) => handleEvent('unlink', p))
        watcher.on('unlinkDir', (p) => handleEvent('unlinkDir', p))

        this.watchers.set(projectPath, watcher)
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error'
        logger.error('Failed to start file watcher:', message)
        resolve({ success: false, error: message })
      }
    })
  }

  /**
   * Stop watching a project directory
   */
  async stopWatching(projectPath: string): Promise<void> {
    const watcher = this.watchers.get(projectPath)
    if (watcher) {
      try {
        await watcher.close()
        logger.info(`FileWatcher stopped for: ${projectPath}`)
      } catch (error) {
        logger.error(`Failed to close watcher for ${projectPath}:`, error)
      } finally {
        this.watchers.delete(projectPath)
      }
    }

    // Clear any pending debounce timers for this project
    for (const [key, timer] of this.debounceTimers) {
      if (key.startsWith(`${projectPath}:`)) {
        clearTimeout(timer)
        this.debounceTimers.delete(key)
      }
    }
  }

  /**
   * Stop all watchers
   */
  async stopAll(): Promise<void> {
    const promises = Array.from(this.watchers.keys()).map((p) => this.stopWatching(p))
    await Promise.all(promises)
  }

  /**
   * Check if watching a project
   */
  isWatching(projectPath: string): boolean {
    return this.watchers.has(projectPath)
  }

  /**
   * Debounce file events to batch rapid changes
   */
  private debouncedEmit(projectPath: string, event: FileWatchEvent): void {
    const key = `${projectPath}:${event.path}:${event.type}`

    // Clear existing timer for this exact event
    const existingTimer = this.debounceTimers.get(key)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    // Set new timer
    const timer = setTimeout(() => {
      this.debounceTimers.delete(key)
      this.emit('fileChange', projectPath, event)
    }, this.DEBOUNCE_MS)

    this.debounceTimers.set(key, timer)
  }
}

// Export singleton instance
export const fileWatcherService = new FileWatcherService()

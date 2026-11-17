import { EventEmitter } from 'events'
import { simpleGit, type SimpleGit, type StatusResult } from 'simple-git'
import * as path from 'path'
import * as fs from 'fs/promises'
import ignore, { Ignore } from 'ignore'
import { logger } from './LoggerService'
import type { GitStatus, GitFileStatus } from '../../shared/types'

// Maximum number of projects to cache before cleanup
const MAX_CACHED_PROJECTS = 20

export class GitService extends EventEmitter {
  private gitInstances: Map<string, SimpleGit> = new Map()
  private ignoreInstances: Map<string, Ignore> = new Map()
  private statusCache: Map<string, GitStatus> = new Map()
  private refreshTimers: Map<string, NodeJS.Timeout> = new Map()
  private accessOrder: string[] = [] // Track access order for LRU eviction

  /**
   * Track project access and evict least recently used if over limit
   */
  private trackAccess(projectPath: string): void {
    // Remove existing entry and add to end (most recent)
    const index = this.accessOrder.indexOf(projectPath)
    if (index !== -1) {
      this.accessOrder.splice(index, 1)
    }
    this.accessOrder.push(projectPath)

    // Evict oldest entries if over limit
    while (this.accessOrder.length > MAX_CACHED_PROJECTS) {
      const oldest = this.accessOrder.shift()
      if (oldest) {
        logger.debug(`Evicting LRU git cache entry: ${oldest}`)
        this.cleanup(oldest)
      }
    }
  }

  /**
   * Initialize git service for a project
   */
  async initialize(projectPath: string): Promise<GitStatus> {
    this.trackAccess(projectPath)
    const isRepo = await this.isGitRepository(projectPath)

    if (!isRepo) {
      const status: GitStatus = { isGitRepo: false, files: {} }
      this.statusCache.set(projectPath, status)
      return status
    }

    // Create git instance
    const git = simpleGit(projectPath)
    this.gitInstances.set(projectPath, git)

    // Load .gitignore
    await this.loadGitIgnore(projectPath)

    // Get initial status
    return this.refreshStatus(projectPath)
  }

  /**
   * Check if path is a git repository
   */
  async isGitRepository(projectPath: string): Promise<boolean> {
    try {
      const gitDir = path.join(projectPath, '.git')
      const stats = await fs.stat(gitDir)
      return stats.isDirectory()
    } catch {
      return false
    }
  }

  /**
   * Get current git status (cached or fresh)
   */
  async getStatus(projectPath: string): Promise<GitStatus> {
    const cached = this.statusCache.get(projectPath)
    if (cached) {
      return cached
    }
    return this.refreshStatus(projectPath)
  }

  /**
   * Refresh git status from disk
   */
  async refreshStatus(projectPath: string): Promise<GitStatus> {
    const git = this.gitInstances.get(projectPath)

    if (!git) {
      // Not initialized or not a git repo
      const cached = this.statusCache.get(projectPath)
      return cached || { isGitRepo: false, files: {} }
    }

    try {
      const statusResult: StatusResult = await git.status()

      const files: Record<string, GitFileStatus> = {}

      // Use the detailed files array for accurate status
      // Each file has: path, index (staged status), working_dir (unstaged status)
      // Status codes: M=modified, A=added, D=deleted, R=renamed, C=copied, U=unmerged, ?=untracked, ' '=unchanged
      for (const file of statusResult.files) {
        const filePath = path.join(projectPath, file.path)

        // Check index (staged) status first - takes priority
        if (file.index === 'A') {
          files[filePath] = 'added'
        } else if (file.index === 'D') {
          files[filePath] = 'deleted'
        } else if (file.index === 'R') {
          files[filePath] = 'renamed'
        } else if (file.index === 'M') {
          files[filePath] = 'added' // Staged modification shown as "added" to index
        } else if (file.index === 'U' || file.working_dir === 'U') {
          files[filePath] = 'conflicted'
        } else if (file.working_dir === 'M') {
          files[filePath] = 'modified'
        } else if (file.working_dir === 'D') {
          files[filePath] = 'deleted'
        } else if (file.index === '?' && file.working_dir === '?') {
          files[filePath] = 'untracked'
        }
      }

      logger.debug(
        `Git status: ${statusResult.files.length} files, ${Object.keys(files).length} with status`
      )

      const status: GitStatus = {
        isGitRepo: true,
        branch: statusResult.current || undefined,
        ahead: statusResult.ahead,
        behind: statusResult.behind,
        files
      }

      this.statusCache.set(projectPath, status)
      logger.debug(
        `Git status refreshed for ${projectPath}: ${Object.keys(files).length} changed files`
      )
      return status
    } catch (err) {
      logger.error('Failed to get git status:', err)
      return { isGitRepo: true, files: {} }
    }
  }

  /**
   * Schedule a status refresh (debounced)
   */
  scheduleRefresh(projectPath: string): void {
    const existingTimer = this.refreshTimers.get(projectPath)
    if (existingTimer) {
      clearTimeout(existingTimer)
    }

    const timer = setTimeout(async () => {
      this.refreshTimers.delete(projectPath)
      const status = await this.refreshStatus(projectPath)
      this.emit('statusChanged', projectPath, status)
    }, 500) // 500ms debounce

    this.refreshTimers.set(projectPath, timer)
  }

  /**
   * Load and parse .gitignore files
   */
  private async loadGitIgnore(projectPath: string): Promise<void> {
    const ig = ignore()

    // Always ignore .git directory
    ig.add('.git')

    // Load root .gitignore
    try {
      const gitignorePath = path.join(projectPath, '.gitignore')
      const content = await fs.readFile(gitignorePath, 'utf-8')
      ig.add(content)
    } catch {
      // No .gitignore file - that's fine
    }

    this.ignoreInstances.set(projectPath, ig)
  }

  /**
   * Check if a file is ignored by .gitignore
   */
  isIgnored(projectPath: string, filePath: string): boolean {
    const ig = this.ignoreInstances.get(projectPath)
    if (!ig) return false

    const relativePath = path.relative(projectPath, filePath)
    return ig.ignores(relativePath)
  }

  /**
   * Get git status for a specific file
   */
  getFileStatus(projectPath: string, filePath: string): GitFileStatus | undefined {
    const status = this.statusCache.get(projectPath)
    if (!status || !status.isGitRepo) return undefined

    // Check if file is in status map
    const fileStatus = status.files[filePath]
    if (fileStatus) return fileStatus

    // Check if ignored
    if (this.isIgnored(projectPath, filePath)) {
      return 'ignored'
    }

    return undefined // Unchanged/tracked file
  }

  /**
   * Check which files from a list are ignored by .gitignore
   * Returns a map of filePath -> 'ignored' for ignored files
   */
  getIgnoredFiles(projectPath: string, filePaths: string[]): Record<string, GitFileStatus> {
    const result: Record<string, GitFileStatus> = {}
    const ig = this.ignoreInstances.get(projectPath)
    if (!ig) return result

    for (const filePath of filePaths) {
      const relativePath = path.relative(projectPath, filePath)
      if (ig.ignores(relativePath)) {
        result[filePath] = 'ignored'
      }
    }

    return result
  }

  /**
   * Clean up resources for a project
   */
  cleanup(projectPath: string): void {
    this.gitInstances.delete(projectPath)
    this.ignoreInstances.delete(projectPath)
    this.statusCache.delete(projectPath)

    const timer = this.refreshTimers.get(projectPath)
    if (timer) {
      clearTimeout(timer)
      this.refreshTimers.delete(projectPath)
    }

    // Remove from access order
    const index = this.accessOrder.indexOf(projectPath)
    if (index !== -1) {
      this.accessOrder.splice(index, 1)
    }

    logger.debug(`Git service cleaned up for: ${projectPath}`)
  }

  /**
   * Clean up all resources
   */
  cleanupAll(): void {
    for (const projectPath of this.gitInstances.keys()) {
      this.cleanup(projectPath)
    }
    this.accessOrder = []
  }
}

// Export singleton instance
export const gitService = new GitService()

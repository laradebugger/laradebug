import { promises as fs } from 'fs'
import * as path from 'path'
import type { FileEntry, FileReadResult, FileWriteResult } from '../../shared/types'

export type { FileEntry, FileReadResult, FileWriteResult }

export interface FileInfo {
  size: number
  modified: Date
  isDirectory: boolean
}

// prettier-ignore
const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.svg', '.bmp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.zip', '.tar', '.gz', '.rar', '.7z',
  '.exe', '.dll', '.so', '.dylib',
  '.mp3', '.mp4', '.wav', '.avi', '.mov', '.mkv',
  '.ttf', '.otf', '.woff', '.woff2', '.eot',
  '.sqlite', '.db', '.lock'
])

// Max file size to load (5MB)
const MAX_FILE_SIZE = 5 * 1024 * 1024

export class FileService {
  /**
   * Read directory contents (non-recursive, on-demand expansion)
   * Sorts: directories first, then files, both alphabetically
   */
  async readDirectory(dirPath: string): Promise<FileEntry[]> {
    try {
      const entries = await fs.readdir(dirPath, { withFileTypes: true })

      const result: FileEntry[] = entries
        .map((entry) => ({
          name: entry.name,
          path: path.join(dirPath, entry.name),
          isDirectory: entry.isDirectory()
        }))
        .sort((a, b) => {
          // Directories first
          if (a.isDirectory && !b.isDirectory) return -1
          if (!a.isDirectory && b.isDirectory) return 1
          // Then alphabetically
          return a.name.localeCompare(b.name)
        })

      return result
    } catch (error) {
      console.error('Failed to read directory:', dirPath, error)
      return []
    }
  }

  /**
   * Read file content
   * Returns error for binary files or files > 5MB
   */
  async readFile(filePath: string): Promise<FileReadResult> {
    const ext = path.extname(filePath).toLowerCase()

    // Check for binary files
    if (BINARY_EXTENSIONS.has(ext)) {
      return {
        content: `[Binary file: ${ext}]`,
        encoding: 'binary',
        size: 0,
        editable: false
      }
    }

    try {
      const stats = await fs.stat(filePath)

      // Check file size
      if (stats.size > MAX_FILE_SIZE) {
        return {
          content: `[File too large: ${(stats.size / 1024 / 1024).toFixed(2)} MB]`,
          encoding: 'utf-8',
          size: stats.size,
          editable: false
        }
      }

      const content = await fs.readFile(filePath, 'utf-8')

      return {
        content,
        encoding: 'utf-8',
        size: stats.size,
        editable: true
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      const missing = (error as NodeJS.ErrnoException)?.code === 'ENOENT'
      return {
        content: `[Error reading file: ${message}]`,
        encoding: 'utf-8',
        size: 0,
        editable: false,
        ...(missing ? { missing: true as const } : {})
      }
    }
  }

  /**
   * Write file content
   */
  async writeFile(filePath: string, content: string): Promise<FileWriteResult> {
    try {
      await fs.writeFile(filePath, content, 'utf-8')
      return { success: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error'
      return { success: false, error: message }
    }
  }

  /**
   * Create a new file. Never replaces a file that is already there.
   */
  async createFile(filePath: string, content: string = ''): Promise<FileWriteResult> {
    try {
      await fs.mkdir(path.dirname(filePath), { recursive: true })
      await fs.writeFile(filePath, content, { encoding: 'utf-8', flag: 'wx' })
      return { success: true }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        return { success: false, error: `"${path.basename(filePath)}" already exists` }
      }
      const message = error instanceof Error ? error.message : 'Failed to create file'
      return { success: false, error: message }
    }
  }

  /**
   * Rename a file or folder. Never replaces an existing target.
   */
  async renameFile(oldPath: string, newPath: string): Promise<FileWriteResult> {
    try {
      // A case-only rename hits the same entry on a case-insensitive disk, so it is allowed
      const caseOnly = oldPath !== newPath && oldPath.toLowerCase() === newPath.toLowerCase()
      if (!caseOnly && (await this.exists(newPath))) {
        return { success: false, error: `"${path.basename(newPath)}" already exists` }
      }
      await fs.rename(oldPath, newPath)
      return { success: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to rename'
      return { success: false, error: message }
    }
  }

  private async exists(targetPath: string): Promise<boolean> {
    try {
      await fs.lstat(targetPath)
      return true
    } catch {
      return false
    }
  }

  /**
   * Get file stats
   */
  async getFileInfo(filePath: string): Promise<FileInfo | null> {
    try {
      const stats = await fs.stat(filePath)
      return {
        size: stats.size,
        modified: stats.mtime,
        isDirectory: stats.isDirectory()
      }
    } catch {
      return null
    }
  }

  /**
   * Check if a path is within a base directory (security check)
   */
  isPathWithinDirectory(filePath: string, baseDir: string): boolean {
    const normalizedPath = path.normalize(filePath)
    const normalizedBase = path.normalize(baseDir)
    return normalizedPath.startsWith(normalizedBase)
  }

  /**
   * Search for files matching a query (recursive)
   * Skips node_modules, vendor, .git, and hidden directories
   * Results are sorted by relevance: exact match > starts with > contains
   */
  async searchFiles(
    baseDir: string,
    query: string,
    maxResults: number = 100
  ): Promise<{ name: string; path: string }[]> {
    const results: { name: string; path: string }[] = []
    const lowerQuery = query.toLowerCase()

    // Directories to skip
    const skipDirs = new Set([
      'node_modules',
      'vendor',
      '.git',
      '.idea',
      '.vscode',
      'storage',
      'bootstrap/cache'
    ])

    const search = async (dir: string): Promise<void> => {
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true })

        for (const entry of entries) {
          const fullPath = path.join(dir, entry.name)
          const relativePath = path.relative(baseDir, fullPath)

          // Skip certain directories
          if (entry.isDirectory()) {
            if (skipDirs.has(entry.name) || skipDirs.has(relativePath)) continue
            await search(fullPath)
          } else {
            // Check if filename matches query
            if (entry.name.toLowerCase().includes(lowerQuery)) {
              results.push({
                name: entry.name,
                path: fullPath
              })
            }
          }
        }
      } catch (error) {
        // Ignore errors for inaccessible directories
      }
    }

    // Calculate relevance score (lower is better)
    const getRelevanceScore = (filename: string, filePath: string): number => {
      const lowerName = filename.toLowerCase()
      const depth = filePath.split('/').length

      if (lowerName === lowerQuery) return depth // Exact match
      if (lowerName.startsWith(lowerQuery)) return 100 + depth // Starts with
      return 200 + depth // Contains
    }

    await search(baseDir)

    // Sort by relevance and limit results
    return results
      .sort((a, b) => getRelevanceScore(a.name, a.path) - getRelevanceScore(b.name, b.path))
      .slice(0, maxResults)
  }
}

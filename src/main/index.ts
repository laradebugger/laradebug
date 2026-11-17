import {
  app,
  shell,
  BrowserWindow,
  ipcMain,
  dialog,
  Tray,
  Menu,
  nativeImage,
  globalShortcut
} from 'electron'
import { readDiskFiles } from './services/ai/diskFiles'
import { isAbsolute, join, normalize, relative } from 'path'
import { assertWithinProject, assertProjectRoot } from './utils/projectPaths'
import { editorCommand } from './utils/editorCommand'
import { pathToFileURL } from 'url'
import { existsSync, statSync } from 'fs'
import { readFile } from 'fs/promises'
import { electronApp, is } from '@electron-toolkit/utils'
import { projectService } from './services/ProjectService'
import { tinkerService } from './services/TinkerService'
import type { ExecuteOptions } from './services/TinkerService'
import { dockerDetectionService } from './services/DockerDetectionService'
import { AutocompleteService, type StringKeyKind } from './services/AutocompleteService'
import { SnippetFiles, type SnippetFolderRef } from './services/SnippetFiles'
import type { DiskFileResult, SnippetRef, SnippetScope } from '../shared/types'
import { DebuggerService } from './services/DebuggerService'
import { PailService } from './services/PailService'
import { SshTunnelService } from './services/SshTunnelService'
import { EditorStateService } from './services/EditorStateService'
import { StatusCheckService } from './services/StatusCheckService'
import { FileService } from './services/FileService'
import { aiService } from './services/AIService'
import { permissionsService } from './services/PermissionsService'
import { fileWatcherService } from './services/FileWatcherService'
import { gitService } from './services/GitService'
import { databaseService, DRAWER_RUN_ID } from './services/DatabaseService'
import { migrationService } from './services/MigrationService'
import { breakGlassService, breakGlassLog } from './services/breakGlass'
import { conversationService } from './services/conversations'
import { migrationLedger } from './services/ai/migrationLedger'
import { migrationInputError } from '../shared/migration'
import { phpRunner } from './services/PhpRunner'
import { logger } from './services/LoggerService'
import { settingsService } from './services/SettingsService'
import { updateService } from './services/UpdateService'
import { createMenu } from './menu'
import { initPhpPath } from './utils/phpResolver'
import { isAppUrl, isSafeExternalUrl } from './utils/navigation'
import { readBranch } from './utils/gitBranch'
import { createDialogFolders } from './utils/dialogFolders'
import { secureWebPreferences } from './utils/windowSecurity'
import { claimSingleInstance } from './utils/singleInstance'
import type {
  AppSettings,
  AIMessage,
  DbToolContext,
  ProposeSqlRequest,
  ToolAnswer,
  ExecutionResult,
  QueryOptions,
  ActivityBatchRequest,
  DockerSettings,
  SshSettings,
  RelationLoadInput,
  SshConfig,
  ProductionSettings,
  SavedConversation,
  SshTestResult,
  ExternalEditor,
  Project,
  CloseConfirmationRequest,
  DatabaseCommitPayload,
  AIProvider,
  ProtectedFolder
} from '../shared/types'
import type {
  DebuggerStatus,
  RunHistoryEntry,
  FkLabelRequest,
  ExportRequest,
  ExportResult
} from '../shared/types'
import { isMosaicLayout, isDatabaseLayout } from '../shared/types'

// Initialize services
const autocompleteService = new AutocompleteService()
// Snippet files by ref: the project's .laradebug/snippets and <userData>/snippets
const snippetFiles = new SnippetFiles({
  userData: app.getPath('userData'),
  projectPath: (id) => projectService.getProjectById(id)?.path ?? null,
  trash: (p) => shell.trashItem(p)
})
const debuggerService = new DebuggerService()
const pailService = new PailService()
const sshTunnelService = new SshTunnelService()
const editorStateService = new EditorStateService()
const statusCheckService = new StatusCheckService()
const fileService = new FileService()

let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null

// File tabs with unsaved edits, reported by the renderer. Closing the window
// or quitting would lose them, so both ask first. The question is shown by
// the renderer (ConfirmModal) so it looks like the rest of the app.
let unsavedFileCount = 0
let discardConfirmed = false
let closeConfirmation: { resolve: (discard: boolean) => void; fallback: NodeJS.Timeout } | null =
  null
const CLOSE_CONFIRMATION_FALLBACK_MS = 5000

function unsavedChangesSummary(): string {
  const what = unsavedFileCount === 1 ? '1 file has' : `${unsavedFileCount} files have`
  return `${what} unsaved changes`
}

/**
 * Native fallback for when the renderer cannot answer (hung or gone).
 */
function confirmDiscardUnsavedNatively(): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return true
  const choice = dialog.showMessageBoxSync(mainWindow, {
    type: 'warning',
    message: unsavedChangesSummary(),
    detail: 'The changes will be lost if you continue.',
    buttons: ['Cancel', 'Discard Changes'],
    defaultId: 0,
    cancelId: 0
  })
  return choice === 1
}

/**
 * Ask the renderer to show the unsaved-changes dialog. Resolves with the
 * user's choice; a second request while one is open is answered with false.
 */
function askToDiscardUnsaved(reason: CloseConfirmationRequest['reason']): Promise<boolean> {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) {
    return Promise.resolve(true)
  }
  if (closeConfirmation) return Promise.resolve(false)

  return new Promise((resolve) => {
    const fallback = setTimeout(() => {
      closeConfirmation = null
      resolve(confirmDiscardUnsavedNatively())
    }, CLOSE_CONFIRMATION_FALLBACK_MS)
    closeConfirmation = { resolve, fallback }
    const request: CloseConfirmationRequest = { count: unsavedFileCount, reason }
    mainWindow?.webContents.send('window:confirmClose', request)
  })
}

/**
 * Hand a link to the default browser or mail client. Anything else is dropped.
 */
function openExternalLink(url: string): void {
  if (isSafeExternalUrl(url)) {
    shell.openExternal(url)
  } else {
    logger.warn('Blocked link with a scheme that is not allowed:', url.slice(0, 200))
  }
}

// Rate limiting for IPC handlers
interface RateLimitEntry {
  count: number
  resetAt: number
}
const rateLimiter = new Map<string, RateLimitEntry>()

// Rate limit configurations for specific channels
const RATE_LIMITS: Record<string, { limit: number; windowMs: number }> = {
  'tinker:execute': { limit: 30, windowMs: 60000 }, // 30 per minute
  'ai:pickAndReadAttachments': { limit: 20, windowMs: 60000 },
  'ai:readDroppedFiles': { limit: 20, windowMs: 60000 },
  'tinker:loadRelation': { limit: 60, windowMs: 60000 },
  'tinker:projectInfo': { limit: 20, windowMs: 60000 },
  'autocomplete:classes': { limit: 60, windowMs: 60000 }, // 60 per minute
  'autocomplete:members': { limit: 120, windowMs: 60000 }, // a chain asks for each class on it
  'autocomplete:keys': { limit: 30, windowMs: 60000 },
  'autocomplete:functions': { limit: 60, windowMs: 60000 },
  'autocomplete:facades': { limit: 60, windowMs: 60000 },
  'autocomplete:modelProperties': { limit: 60, windowMs: 60000 },
  'ai:chat': { limit: 20, windowMs: 60000 }, // 20 per minute
  'ai:proposeSql': { limit: 20, windowMs: 60000 },
  'migration:migrate': { limit: 20, windowMs: 60000 },
  'conversations:save': { limit: 30, windowMs: 60000 },
  'migration:rollback': { limit: 20, windowMs: 60000 },
  'ai:complete': { limit: 30, windowMs: 60000 }, // 30 per minute
  'database:getData': { limit: 60, windowMs: 60000 },
  'database:getFkLabels': { limit: 240, windowMs: 60000 }, // a few per page
  'ai:getModels': { limit: 10, windowMs: 60000 } // 10 per minute
}

/**
 * Check rate limit for a channel. Throws if limit exceeded.
 * Call at the start of high-frequency IPC handlers.
 */
function checkRateLimit(channel: string): void {
  const config = RATE_LIMITS[channel]
  if (!config) return // No limit configured for this channel

  const now = Date.now()
  const entry = rateLimiter.get(channel) || { count: 0, resetAt: now + config.windowMs }

  // Reset window if expired
  if (now > entry.resetAt) {
    entry.count = 0
    entry.resetAt = now + config.windowMs
  }

  // Check limit
  if (entry.count >= config.limit) {
    throw new Error(`Rate limit exceeded for ${channel}. Please wait before retrying.`)
  }

  entry.count++
  rateLimiter.set(channel, entry)
}

/**
 * The path is a known project's folder or sits under one (files, folders, search roots).
 * Every path from the renderer is checked in main; utils/projectPaths.ts has the rules.
 */
function validatePathWithinProject(filePath: unknown): void {
  assertWithinProject(filePath, projectService.getRecentProjects())
}

/** The path is exactly a known project's folder: anything that runs PHP, git or a watcher there. */
function requireProjectRoot(projectPath: unknown): void {
  assertProjectRoot(projectPath, projectService.getRecentProjects())
}

/**
 * True when the path is the root folder of a known project.
 */
function isProjectRoot(filePath: string): boolean {
  const normalizedPath = normalize(filePath)
  return projectService
    .getRecentProjects()
    .some((project) => relative(normalize(project.path), normalizedPath) === '')
}

function createTray(): void {
  // Use the template image - macOS will handle dark/light mode automatically
  const iconPath = is.dev
    ? join(__dirname, '../../resources/trayTemplate.png')
    : join(process.resourcesPath, 'trayTemplate.png')

  if (!existsSync(iconPath)) {
    logger.warn('Tray icon not found:', iconPath)
    return
  }

  const icon = nativeImage.createFromPath(iconPath)
  icon.setTemplateImage(true)

  tray = new Tray(icon)
  tray.setToolTip('Laradebug')

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show Window',
      click: () => {
        if (mainWindow) {
          mainWindow.show()
          mainWindow.focus()
        } else {
          createWindow()
        }
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        app.quit()
      }
    }
  ])

  tray.setContextMenu(contextMenu)

  // Click on tray icon shows the window
  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.focus()
      } else {
        mainWindow.show()
      }
    } else {
      createWindow()
    }
  })
}

function createWindow(): void {
  // Set app icon path based on environment
  const iconPath = is.dev
    ? join(__dirname, '../../resources/icon.icns')
    : join(process.resourcesPath, 'icon.icns')

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 15, y: 10 },
    backgroundColor: '#000000',
    icon: iconPath,
    webPreferences: secureWebPreferences(join(__dirname, '../preload/index.js'))
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.maximize()
    mainWindow?.show()

    // Set up update service with main window
    if (mainWindow) {
      updateService.setMainWindow(mainWindow)
    }
  })

  // Fullscreen change events
  mainWindow.on('enter-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreenChange', true)
  })

  mainWindow.on('leave-full-screen', () => {
    mainWindow?.webContents.send('window:fullscreenChange', false)
  })

  mainWindow.on('close', (event) => {
    if (unsavedFileCount === 0 || discardConfirmed) return
    event.preventDefault()
    askToDiscardUnsaved('close').then((discard) => {
      if (!discard) return
      discardConfirmed = true
      mainWindow?.close()
    })
  })

  mainWindow.on('closed', () => {
    unsavedFileCount = 0
    discardConfirmed = false
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    openExternalLink(details.url)
    return { action: 'deny' }
  })

  const rendererFile = join(__dirname, '../renderer/index.html')
  const devServerUrl = is.dev ? process.env['ELECTRON_RENDERER_URL'] : undefined
  const appUrl = devServerUrl ?? pathToFileURL(rendererFile).href

  // The window only ever shows the app's own page. A link that would navigate
  // it elsewhere opens in the browser instead, because any page loaded here
  // would get the preload API.
  mainWindow.webContents.on('will-navigate', (event) => {
    if (isAppUrl(event.url, appUrl)) return
    event.preventDefault()
    openExternalLink(event.url)
  })

  // Load the app
  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl)
  } else {
    mainWindow.loadFile(rendererFile)
  }
}

// ============ IPC Handlers ============

// Where each file dialog opens (Electron 43+ opens every dialog without a folder in Downloads)
const dialogFolders = createDialogFolders({
  home: app.getPath('home'),
  downloads: app.getPath('downloads'),
  isDirectory: (path) => {
    try {
      return statSync(path).isDirectory()
    } catch {
      return false
    }
  },
  recentProjectPath: () => {
    const latest = [...projectService.getRecentProjects()].sort((a, b) =>
      String(b.lastOpened ?? '').localeCompare(String(a.lastOpened ?? ''))
    )[0]
    return latest?.path ?? null
  }
})

// App Info
ipcMain.handle('app:getInfo', () => {
  return {
    name: app.getName(),
    version: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node
  }
})

// Dialog
// Files for the assistant, anywhere on disk. No path from the page reaches the reader: a pick is
// the dialog and the read in one handler; a drop's paths come from the preload, which resolves real
// File objects (webUtils.getPathForFile is '' for a File made in JS). diskFiles.ts refuses secrets.
ipcMain.handle('ai:pickAndReadAttachments', async (): Promise<DiskFileResult[]> => {
  checkRateLimit('ai:pickAndReadAttachments')
  const result = await dialog.showOpenDialog({
    properties: ['openFile', 'multiSelections'],
    title: 'Attach to the assistant',
    defaultPath: dialogFolders.defaultPath('attach')
  })
  if (result.canceled) return []
  dialogFolders.remember('attach', result.filePaths[0])
  return readDiskFiles(result.filePaths)
})

ipcMain.handle('ai:readDroppedFiles', async (_event, paths: unknown): Promise<DiskFileResult[]> => {
  checkRateLimit('ai:readDroppedFiles')
  if (
    !Array.isArray(paths) ||
    !paths.every((p) => typeof p === 'string' && isAbsolute(p) && !p.includes('\0'))
  )
    return []
  return readDiskFiles(paths)
})

ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    title: 'Select Laravel Project',
    defaultPath: dialogFolders.defaultPath('project')
  })

  if (result.canceled) {
    return null
  }

  dialogFolders.remember('project', result.filePaths[0])
  return result.filePaths[0]
})

ipcMain.handle(
  'dialog:selectFile',
  async (
    _event,
    options?: { title?: string; showHiddenFiles?: boolean; filters?: Electron.FileFilter[] }
  ) => {
    // Its one caller picks an SSH key, so it opens in ~/.ssh
    const result = await dialog.showOpenDialog({
      properties: ['openFile', ...(options?.showHiddenFiles ? ['showHiddenFiles' as const] : [])],
      title: options?.title || 'Select File',
      filters: options?.filters,
      defaultPath: dialogFolders.defaultPath('sshKey')
    })

    if (result.canceled) {
      return null
    }

    dialogFolders.remember('sshKey', result.filePaths[0])
    return result.filePaths[0]
  }
)

ipcMain.handle(
  'dialog:saveFile',
  async (
    _event,
    options: {
      title: string
      defaultPath: string
      filters: { name: string; extensions: string[] }[]
      content: string
    }
  ) => {
    const { writeFile } = await import('fs/promises')

    const result = await dialog.showSaveDialog({
      title: options.title,
      defaultPath: dialogFolders.defaultPath('save', options.defaultPath),
      filters: options.filters
    })

    if (result.canceled || !result.filePath) {
      return { success: false }
    }
    dialogFolders.remember('save', result.filePath)

    try {
      await writeFile(result.filePath, options.content, 'utf-8')
      return { success: true, filePath: result.filePath }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Failed to save file'
      }
    }
  }
)

// Project Management
ipcMain.handle('project:validate', async (_event, path: string) => {
  return await projectService.validateProject(path)
})

ipcMain.handle('project:getRecent', () => {
  return projectService.getRecentProjects()
})

ipcMain.handle('project:add', (_event, project: Project) => {
  return projectService.addProject(project)
})

ipcMain.handle('project:remove', (_event, id: string) => {
  projectService.removeProject(id)
})

ipcMain.handle('project:getById', (_event, id: string) => {
  return projectService.getProjectById(id)
})

ipcMain.handle('project:getByPath', (_event, path: string) => {
  return projectService.getProjectByPath(path)
})

ipcMain.handle('project:exists', (_event, id: string) => projectService.exists(id))
ipcMain.handle('project:icon', (_event, id: string) => projectService.icon(id))
ipcMain.handle('project:markOpened', (_event, id: string) => projectService.markOpened(id))
ipcMain.handle('project:setVersions', (_event, id: string, v: { php?: string; laravel?: string }) =>
  projectService.setVersions(id, v)
)
// The branch of a project that may not be open; read-only, no watcher
ipcMain.handle('git:branch', async (_event, projectPath: string) => {
  try {
    requireProjectRoot(projectPath)
  } catch {
    return null
  }
  return readBranch(projectPath)
})

ipcMain.handle(
  'project:updateDocker',
  (_event, projectId: string, docker: DockerSettings | undefined) => {
    projectService.updateProjectDocker(projectId, docker)
  }
)

// Docker Detection
ipcMain.handle('docker:detect', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await dockerDetectionService.detectProjectType(projectPath)
})

ipcMain.handle(
  'docker:testConnection',
  async (_event, projectPath: string, dockerSettings?: DockerSettings) => {
    requireProjectRoot(projectPath)
    return await tinkerService.testConnection(projectPath, dockerSettings)
  }
)

// PHP Discovery (local PHP versions installed on the host)
ipcMain.handle('php:discoverVersions', async () => {
  const { discoverPhpVersions } = await import('./services/PhpDetectionService')
  return await discoverPhpVersions()
})

// Migration cards: write the file, run it, roll it back. Main refuses migrate and rollback on
// production and SSH, and re-previews a file that changed since the card showed it
ipcMain.handle(
  'migration:write',
  async (
    _event,
    req: {
      conversationId: string
      ctx: DbToolContext
      name: string
      source: string
      replaces: string | null
    }
  ) => {
    requireProjectRoot(req.ctx.projectPath)
    const bad = migrationInputError({ description: 'x', name: req.name, source: req.source })
    if (bad) throw new Error(bad)
    // The one overwrite: the file the revised proposal of this conversation wrote, still as it was
    // written and not run
    if (req.replaces !== null) {
      const grant = migrationLedger.mayReplace(req.conversationId, req.replaces)
      if (!grant) throw new Error(`${req.replaces} is not the file this proposal replaces`)
      const refused = await migrationService.replaceRefusal(req.ctx, req.replaces, grant.source)
      if (refused) throw new Error(refused)
    }
    return migrationService.write(req.ctx.projectPath, req.name, req.source, req.replaces)
  }
)

// Preview SQL on the card: the user asked, so it runs whatever the file holds; never on production
// or SSH (the service refuses)
ipcMain.handle('migration:preview', async (_event, ctx: DbToolContext, source: string) => {
  checkRateLimit('migration:migrate')
  requireProjectRoot(ctx.projectPath)
  return migrationService.preview(ctx, source)
})

ipcMain.handle(
  'migration:migrate',
  async (_event, ctx: DbToolContext, path: string, previewed: string) => {
    checkRateLimit('migration:migrate')
    requireProjectRoot(ctx.projectPath)
    const result = await migrationService.migrate(ctx, path, previewed)
    if (result.status === 'migrated') migrationLedger.markPath(path, 'migrated')
    return result
  }
)

ipcMain.handle('migration:rollback', async (_event, ctx: DbToolContext, path: string) => {
  checkRateLimit('migration:rollback')
  requireProjectRoot(ctx.projectPath)
  const result = await migrationService.rollback(ctx, path)
  if (result.status === 'rolledBack') migrationLedger.markPath(path, 'rolledBack')
  return result
})

ipcMain.handle(
  'project:updateProduction',
  (_event, projectId: string, production: ProductionSettings) => {
    projectService.updateProjectProduction(projectId, production)
  }
)

// SSH Remote
ipcMain.handle(
  'project:updateSshConfigs',
  (_event, projectId: string, configs: SshConfig[] | undefined) => {
    projectService.updateProjectSshConfigs(projectId, configs)
  }
)

ipcMain.handle('ssh:getConfigHosts', async () => {
  const { readSshConfig } = await import('./utils/sshConfigParser')
  return readSshConfig()
})

ipcMain.handle('ssh:testConnection', async (_event, ssh: SshSettings): Promise<SshTestResult> => {
  const { spawn: spawnProcess } = await import('child_process')
  const { validateSshSettings } = await import('./utils/validateDockerSettings')
  const { buildSshArgs } = await import('./utils/tinkerCommand')

  try {
    validateSshSettings(ssh)
  } catch (err) {
    return {
      connected: false,
      artisanFound: false,
      error: err instanceof Error ? err.message : 'Validation failed'
    }
  }

  const remotePath = ssh.remotePath
  const phpPath = ssh.remotePhpPath || 'php'

  // Single SSH command that checks connectivity, artisan, PHP version, and Laravel version
  const remoteCmd = `cd ${remotePath} && test -f artisan && echo 'ARTISAN_OK' && ${phpPath} -v 2>&1 | head -1 && ${phpPath} artisan --version 2>&1`

  const args = buildSshArgs(ssh)
  args.push(remoteCmd)

  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''

    const proc = spawnProcess('ssh', args, { timeout: 15000 })

    proc.stdout?.on('data', (data: Buffer) => {
      stdout += data.toString()
    })

    proc.stderr?.on('data', (data: Buffer) => {
      stderr += data.toString()
    })

    proc.on('close', (exitCode) => {
      if (exitCode !== 0) {
        const errorMsg = stderr.trim() || `SSH connection failed (exit code ${exitCode})`
        resolve({
          connected: false,
          artisanFound: false,
          error: errorMsg
        })
        return
      }

      const lines = stdout.trim().split('\n')
      const artisanFound = lines.some((l) => l.trim() === 'ARTISAN_OK')

      // Parse PHP version from output like "PHP 8.2.0 (cli) ..."
      const phpLine = lines.find((l) => l.startsWith('PHP '))
      const phpMatch = phpLine?.match(/PHP (\d+\.\d+\.\d+)/)
      const phpVersion = phpMatch ? phpMatch[1] : undefined

      // Parse Laravel version from output like "Laravel Framework 10.0.0"
      const laravelLine = lines.find((l) => l.includes('Laravel Framework'))
      const laravelMatch = laravelLine?.match(/Laravel Framework (\S+)/)
      const laravelVersion = laravelMatch ? laravelMatch[1] : undefined

      resolve({
        connected: true,
        artisanFound,
        phpVersion,
        laravelVersion,
        error: artisanFound ? undefined : `artisan not found at ${remotePath}`
      })
    })

    proc.on('error', (err) => {
      resolve({
        connected: false,
        artisanFound: false,
        error: `Failed to spawn ssh: ${err.message}`
      })
    })
  })
})

// Tinker Execution
ipcMain.handle('tinker:start', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await tinkerService.startSession(projectPath)
})

ipcMain.handle(
  'tinker:execute',
  async (_event, sessionId: string, code: string, options?: ExecuteOptions) => {
    checkRateLimit('tinker:execute')
    return await tinkerService.execute(sessionId, code, options)
  }
)

ipcMain.handle('tinker:stop', async (_event, sessionId: string) => {
  await tinkerService.stopSession(sessionId)
})

ipcMain.handle('tinker:cancel', async (_event, sessionId: string) => {
  return tinkerService.cancelExecution(sessionId)
})

// One relation of one model, loaded by key through the runner's result mode
ipcMain.handle(
  'tinker:loadRelation',
  async (_event, projectPath: string, input: RelationLoadInput, sshSettings?: SshSettings) => {
    requireProjectRoot(projectPath)
    checkRateLimit('tinker:loadRelation')
    return await tinkerService.loadRelation(projectPath, input, sshSettings)
  }
)

// PHP, Laravel and the database the status bar shows; one call per session start or target change
ipcMain.handle(
  'tinker:projectInfo',
  async (_event, projectPath: string, sshSettings?: SshSettings) => {
    checkRateLimit('tinker:projectInfo')
    requireProjectRoot(projectPath)
    return await tinkerService.projectInfo(projectPath, sshSettings)
  }
)

// Autocomplete
ipcMain.handle('autocomplete:classes', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  checkRateLimit('autocomplete:classes')
  return await autocompleteService.getProjectClasses(projectPath)
})

ipcMain.handle('autocomplete:members', async (_event, className: string, projectPath: string) => {
  requireProjectRoot(projectPath)
  checkRateLimit('autocomplete:members')
  return await autocompleteService.getClassMembers(className, projectPath)
})

ipcMain.handle('autocomplete:keys', async (_event, kind: StringKeyKind, projectPath: string) => {
  requireProjectRoot(projectPath)
  checkRateLimit('autocomplete:keys')
  return await autocompleteService.getStringKeys(kind, projectPath)
})

ipcMain.handle('autocomplete:functions', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  checkRateLimit('autocomplete:functions')
  return await autocompleteService.getProjectFunctions(projectPath)
})

ipcMain.handle('autocomplete:facades', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  checkRateLimit('autocomplete:facades')
  return await autocompleteService.getProjectFacades(projectPath)
})

ipcMain.handle(
  'autocomplete:modelProperties',
  async (_event, modelClass: string, projectPath: string) => {
    requireProjectRoot(projectPath)
    checkRateLimit('autocomplete:modelProperties')
    return await autocompleteService.getModelProperties(modelClass, projectPath)
  }
)

// Snippet files (R6): by ref only; main resolves and checks every path
ipcMain.handle('snippets:list', (_e, scope: SnippetScope, projectId?: string) =>
  snippetFiles.list(scope, projectId)
)
ipcMain.handle('snippets:read', (_e, ref: SnippetRef) => snippetFiles.read(ref))
ipcMain.handle('snippets:write', (_e, ref: SnippetRef, code: string, create?: boolean) =>
  snippetFiles.write(ref, code, { create: !!create })
)
ipcMain.handle('snippets:rename', (_e, ref: SnippetRef, slug: string) =>
  snippetFiles.rename(ref, slug)
)
ipcMain.handle('snippets:move', (_e, ref: SnippetRef, folder: string | null) =>
  snippetFiles.move(ref, folder)
)
ipcMain.handle(
  'snippets:copy',
  (_e, ref: SnippetRef, toScope: SnippetScope, projectId?: string, folder?: string | null) =>
    snippetFiles.copy(ref, toScope, projectId, folder)
)
ipcMain.handle(
  'snippets:createFolder',
  (_e, scope: SnippetScope, slug: string, projectId?: string) =>
    snippetFiles.createFolder(scope, slug, projectId)
)
ipcMain.handle(
  'snippets:renameFolder',
  (_e, scope: SnippetScope, slug: string, newSlug: string, projectId?: string) =>
    snippetFiles.renameFolder(scope, slug, newSlug, projectId)
)
ipcMain.handle('snippets:trash', (_e, target: SnippetRef | SnippetFolderRef) =>
  snippetFiles.trash(target)
)
ipcMain.handle('snippets:reveal', async (_e, ref: SnippetRef) => {
  shell.showItemInFolder(await snippetFiles.pathOf(ref))
})

// Debugger Server
ipcMain.handle('ray:start', async (_event, port?: number) => {
  // The Capture switch and Try again pass no port: the setting decides, as at launch
  const resolved = port || settingsService.getAll().rayPort
  const result = await debuggerService.startServer(resolved)
  // Notify renderer if port is in use - it will show a styled modal
  if (!result.success && result.error?.includes('already in use')) {
    mainWindow?.webContents.send('ray:portConflict', { port: resolved })
  }
  return result
})

ipcMain.handle('ray:stop', async () => {
  const result = await debuggerService.stopServer()
  return result
})

// Continue or Stop a script waiting in ray()->pause()
ipcMain.handle('ray:releaseLock', (_event, name: unknown, stop: unknown) => {
  if (typeof name === 'string') debuggerService.releaseLock(name, stop === true)
})

ipcMain.handle('ray:status', (): DebuggerStatus => {
  return { isRunning: debuggerService.isRunning(), ports: debuggerService.ports() }
})

// Check Debugger Installation
ipcMain.handle('project:checkRay', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await projectService.checkDebuggerInstalled(projectPath)
})

// Project Environment
ipcMain.handle('project:getEnv', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  // Try .env file first (fast)
  const envFiles = ['.env', '.env.local']
  for (const file of envFiles) {
    try {
      const envContent = await readFile(join(projectPath, file), 'utf-8')
      const match = envContent.match(/^APP_ENV=(.*)$/m)
      if (match) {
        return { env: match[1].trim().toLowerCase() }
      }
    } catch {
      // File doesn't exist, try next
    }
  }

  // Fall back to `php artisan env` which respects cached config and system env vars
  try {
    const { spawn: spawnProcess } = await import('child_process')
    const { resolvePhpPath } = await import('./utils/phpResolver')
    const env: string = await new Promise((resolve) => {
      let stdout = ''
      const proc = spawnProcess(resolvePhpPath(), ['artisan', 'env'], {
        cwd: projectPath,
        timeout: 5000
      })
      proc.stdout?.on('data', (data: Buffer) => {
        stdout += data.toString()
      })
      proc.on('close', () => {
        // Output is like: "The application environment is production."
        // or just "production" depending on version
        const m = stdout.match(/\b(production|staging|local|testing|development)\b/i)
        resolve(m ? m[1].toLowerCase() : 'unknown')
      })
      proc.on('error', () => resolve('unknown'))
    })
    return { env }
  } catch {
    return { env: 'unknown' }
  }
})

// Service Status Checks
ipcMain.handle(
  'status:checkAll',
  async (_event, projectPath: string, sshSettings?: SshSettings) => {
    requireProjectRoot(projectPath)
    return await statusCheckService.checkAllStatuses(projectPath, sshSettings)
  }
)

// Forward Debugger events to renderer
debuggerService.on('rayEvent', (event) => {
  if (mainWindow) {
    mainWindow.webContents.send('ray:event', event)
  }
})

// Pail Service
ipcMain.handle('pail:start', async (_event, projectPath: string, sshSettings?: SshSettings) => {
  requireProjectRoot(projectPath)
  return await pailService.start(projectPath, sshSettings)
})

ipcMain.handle('pail:stop', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await pailService.stop(projectPath)
})

ipcMain.handle('pail:status', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return { isRunning: pailService.isRunning(projectPath) }
})

// Forward Pail log events to renderer
pailService.on('log', (projectPath, entry) => {
  if (mainWindow) {
    mainWindow.webContents.send('pail:log', projectPath, entry)
  }
})

pailService.on('stopped', (projectPath) => {
  if (mainWindow) {
    mainWindow.webContents.send('pail:stopped', projectPath)
  }
})

pailService.on('pail-error', (projectPath, message) => {
  if (mainWindow) {
    mainWindow.webContents.send('pail:error', projectPath, message)
  }
})

// SSH Tunnel Service
ipcMain.handle('sshTunnel:open', async (_event, sshSettings: SshSettings, ports: number[]) => {
  return await sshTunnelService.openTunnel(sshSettings, ports)
})

ipcMain.handle('sshTunnel:close', async (_event, sshSettings: SshSettings) => {
  await sshTunnelService.closeTunnel(sshSettings)
})

ipcMain.handle('sshTunnel:status', (_event, sshSettings: SshSettings) => {
  return { isOpen: sshTunnelService.isOpen(sshSettings) }
})

// Editor State
ipcMain.handle('editor:getState', (_event, projectId: string) => {
  return editorStateService.getEditorState(projectId)
})

ipcMain.handle('editor:saveState', (_event, projectId: string, code: string) => {
  editorStateService.saveEditorState(projectId, code)
})

ipcMain.handle('editor:getLayout', (_event, projectId: string) => {
  return editorStateService.getLayout(projectId)
})

ipcMain.handle('editor:saveLayout', (_event, projectId: string, layout: unknown) => {
  if (!isMosaicLayout(layout)) return
  editorStateService.saveLayout(projectId, layout)
})

ipcMain.handle('editor:getDatabaseLayout', (_event, projectId: string) => {
  return editorStateService.getDatabaseLayout(projectId)
})

ipcMain.handle('editor:saveDatabaseLayout', (_event, projectId: string, layout: unknown) => {
  if (!isDatabaseLayout(layout)) return
  editorStateService.saveDatabaseLayout(projectId, layout)
})

ipcMain.handle('editor:getHistory', (_event, projectId: string) => {
  return editorStateService.getRunHistory(projectId)
})

ipcMain.handle(
  'editor:addHistory',
  (_event, projectId: string, entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>) => {
    return editorStateService.addRunHistoryEntry(projectId, entry)
  }
)

ipcMain.handle('editor:clearHistory', (_event, projectId: string) => {
  editorStateService.clearRunHistory(projectId)
})

// PHP Code Formatting
ipcMain.handle('editor:formatPhp', async (_event, code: string) => {
  try {
    const prettier = await import('prettier')
    const phpPlugin = await import('@prettier/plugin-php')

    const hasOpenTag = code.trimStart().startsWith('<?php') || code.trimStart().startsWith('<?')
    const wrappedCode = hasOpenTag ? code : `<?php\n${code}`

    let formatted = await prettier.format(wrappedCode, {
      parser: 'php',
      plugins: [phpPlugin.default || phpPlugin],
      tabWidth: 4,
      singleQuote: true,
      trailingComma: 'all',
      printWidth: 100
    })

    if (!hasOpenTag) {
      formatted = formatted.replace(/^<\?php\n/, '')
    }

    return { success: true, code: formatted }
  } catch (err: any) {
    return {
      success: false,
      code,
      error: err?.message || 'Failed to format PHP code'
    }
  }
})

// Settings
ipcMain.handle('settings:getAll', () => {
  return settingsService.getAll()
})

ipcMain.handle('settings:get', (_event, key: keyof AppSettings) => {
  return settingsService.get(key)
})

ipcMain.handle(
  'settings:set',
  (_event, key: keyof AppSettings, value: AppSettings[keyof AppSettings]) => {
    settingsService.set(key, value)
  }
)

ipcMain.handle('settings:update', (_event, updates: Partial<AppSettings>) => {
  settingsService.update(updates)
})

ipcMain.handle('settings:reset', () => {
  settingsService.reset()
})

// File System Operations
ipcMain.handle('fs:readDirectory', async (_event, dirPath: string) => {
  validatePathWithinProject(dirPath)
  return await fileService.readDirectory(dirPath)
})

ipcMain.handle('fs:readFile', async (_event, filePath: string) => {
  validatePathWithinProject(filePath)
  return await fileService.readFile(filePath)
})

ipcMain.handle('fs:writeFile', async (_event, filePath: string, content: string) => {
  validatePathWithinProject(filePath)
  return await fileService.writeFile(filePath, content)
})

ipcMain.handle('fs:deleteFile', async (_event, filePath: string) => {
  validatePathWithinProject(filePath)
  if (isProjectRoot(filePath)) {
    return { success: false, error: 'The project folder itself cannot be deleted from here' }
  }
  try {
    // Move to the Trash so a wrong click can be undone in Finder
    await shell.trashItem(filePath)
    return { success: true }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Failed to delete' }
  }
})

ipcMain.handle('fs:renameFile', async (_event, oldPath: string, newPath: string) => {
  validatePathWithinProject(oldPath)
  validatePathWithinProject(newPath)
  if (isProjectRoot(oldPath)) {
    return { success: false, error: 'The project folder itself cannot be renamed from here' }
  }
  return await fileService.renameFile(oldPath, newPath)
})

ipcMain.handle('fs:createFile', async (_event, filePath: string, content: string = '') => {
  validatePathWithinProject(filePath)
  return await fileService.createFile(filePath, content)
})

ipcMain.handle('fs:createFolder', async (_event, folderPath: string) => {
  validatePathWithinProject(folderPath)
  const { mkdir } = await import('fs/promises')
  try {
    await mkdir(folderPath, { recursive: true })
    return { success: true }
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create folder'
    }
  }
})

ipcMain.handle('fs:showInFinder', async (_event, filePath: string) => {
  validatePathWithinProject(filePath)
  const { shell } = await import('electron')
  shell.showItemInFolder(filePath)
  return { success: true }
})

ipcMain.handle('fs:searchFiles', async (_event, baseDir: string, query: string) => {
  validatePathWithinProject(baseDir)
  return await fileService.searchFiles(baseDir, query)
})

ipcMain.handle('fs:openInExternalEditor', async (_event, filePath: string) => {
  validatePathWithinProject(filePath)
  const { spawn } = await import('child_process')
  const settings = settingsService.getAll()
  const editor: ExternalEditor = settings.externalEditor || 'vscode'
  const customCommand = settings.externalEditorCustomCommand || ''

  const built = editorCommand(editor, customCommand, filePath)
  if ('error' in built) return { success: false, error: built.error }
  const { cmd: command, args } = built

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      detached: true,
      stdio: 'ignore'
    })

    child.on('error', (error) => {
      logger.error(`Failed to open in external editor (${command}):`, error)
      resolve({
        success: false,
        error: `Failed to open with ${command}. Make sure the editor is installed.`
      })
    })

    // Unref to allow the parent process to exit independently
    child.unref()

    // If no error within 500ms, consider it successful
    setTimeout(() => {
      resolve({ success: true })
    }, 500)
  })
})

// ============ File Watcher IPC Handlers ============

ipcMain.handle('watcher:start', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await fileWatcherService.startWatching(projectPath)
})

ipcMain.handle('watcher:stop', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  await fileWatcherService.stopWatching(projectPath)
  return { success: true }
})

ipcMain.handle('watcher:status', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return { isWatching: fileWatcherService.isWatching(projectPath) }
})

// ============ Git IPC Handlers ============

ipcMain.handle('git:initialize', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await gitService.initialize(projectPath)
})

ipcMain.handle('git:getStatus', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await gitService.getStatus(projectPath)
})

ipcMain.handle('git:refreshStatus', async (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return await gitService.refreshStatus(projectPath)
})

ipcMain.handle('git:isIgnored', (_event, projectPath: string, filePath: string) => {
  requireProjectRoot(projectPath)
  validatePathWithinProject(filePath)
  return gitService.isIgnored(projectPath, filePath)
})

ipcMain.handle('git:getFileStatus', (_event, projectPath: string, filePath: string) => {
  requireProjectRoot(projectPath)
  validatePathWithinProject(filePath)
  return gitService.getFileStatus(projectPath, filePath)
})

ipcMain.handle('git:getIgnoredFiles', (_event, projectPath: string, filePaths: string[]) => {
  requireProjectRoot(projectPath)
  return gitService.getIgnoredFiles(projectPath, filePaths)
})

ipcMain.handle('git:cleanup', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  gitService.cleanup(projectPath)
  return { success: true }
})

// ============ Database IPC Handlers ============

ipcMain.handle(
  'database:getAvailableConnections',
  async (_event, projectPath: string, sshSettings?: SshSettings) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.getAvailableConnections(projectPath, sshSettings)
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:getConnectionInfo',
  async (
    _event,
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.getConnectionInfo(
        projectPath,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:getTables',
  async (
    _event,
    projectPath: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.getTables(
        projectPath,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:getColumns',
  async (
    _event,
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.getTableColumns(
        projectPath,
        table,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:getForeignKeys',
  async (
    _event,
    projectPath: string,
    table: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.getForeignKeys(
        projectPath,
        table,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      console.error('Failed to load foreign keys:', err)
      return []
    }
  }
)

ipcMain.handle(
  'database:getFkLabels',
  async (
    _event,
    projectPath: string,
    requests: FkLabelRequest[],
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    checkRateLimit('database:getFkLabels')
    return await databaseService.getFkLabels(
      projectPath,
      Array.isArray(requests) ? requests : [],
      sshSettings,
      connectionName,
      databaseOverride
    )
  }
)

ipcMain.handle(
  'database:explain',
  async (
    _event,
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    return await databaseService.explain(
      projectPath,
      sql,
      sshSettings,
      connectionName,
      databaseOverride
    )
  }
)

ipcMain.handle(
  'database:getData',
  async (
    _event,
    projectPath: string,
    table: string,
    options: QueryOptions,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    checkRateLimit('database:getData')
    try {
      return await databaseService.getTableData(
        projectPath,
        table,
        options,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:executeRaw',
  async (
    _event,
    projectPath: string,
    sql: string,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.executeRawSql(
        projectPath,
        sql,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

ipcMain.handle(
  'database:activityBatch',
  async (
    _event,
    projectPath: string,
    request: ActivityBatchRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    return await databaseService.activityBatch(
      projectPath,
      request,
      sshSettings,
      connectionName,
      databaseOverride
    )
  }
)

// Export CSV: the save dialog, then the rows, then the file — the rows never cross IPC
ipcMain.handle(
  'database:exportCsv',
  async (
    _event,
    projectPath: string,
    request: ExportRequest,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ): Promise<ExportResult> => {
    requireProjectRoot(projectPath)
    const { writeFile } = await import('fs/promises')
    const { toCsv } = await import('./utils/csv')
    const name =
      'rows' in request ? 'query.csv' : `${request.table.replace(/[^a-zA-Z0-9_]/g, '')}.csv`
    const picked = await dialog.showSaveDialog({
      title: 'Export CSV',
      defaultPath: dialogFolders.defaultPath('save', name),
      filters: [{ name: 'CSV', extensions: ['csv'] }]
    })
    if (picked.canceled || !picked.filePath) return { path: null, rows: 0, capped: false }
    dialogFolders.remember('save', picked.filePath)
    const { columns, rows, capped } = await databaseService.exportRows(
      projectPath,
      request,
      sshSettings,
      connectionName,
      databaseOverride
    )
    await writeFile(picked.filePath, toCsv(columns, rows), 'utf-8')
    return { path: picked.filePath, rows: rows.length, capped }
  }
)

// Stops one of the drawer's runs (an activity batch) where it runs; only the drawer's own ids
ipcMain.handle('database:cancel', (_event, runId: string) => {
  if (typeof runId !== 'string' || !DRAWER_RUN_ID.test(runId)) return false
  return phpRunner.cancel(runId)
})

ipcMain.handle(
  'database:commitChanges',
  async (
    _event,
    projectPath: string,
    payload: DatabaseCommitPayload,
    sshSettings?: SshSettings,
    connectionName?: string,
    databaseOverride?: string
  ) => {
    requireProjectRoot(projectPath)
    try {
      return await databaseService.commitChanges(
        projectPath,
        payload,
        sshSettings,
        connectionName,
        databaseOverride
      )
    } catch (err) {
      throw new Error(err instanceof Error ? err.message : String(err))
    }
  }
)

// ============ Forward Watcher/Git Events to Renderer ============

// File watcher events
fileWatcherService.on('fileChange', (projectPath, event) => {
  if (mainWindow) {
    mainWindow.webContents.send('watcher:fileChange', projectPath, event)
  }
  // Trigger git status refresh on file changes
  gitService.scheduleRefresh(projectPath)
})

fileWatcherService.on('error', (projectPath, error) => {
  if (mainWindow) {
    mainWindow.webContents.send('watcher:error', projectPath, error)
  }
})

// Git status change events
gitService.on('statusChanged', (projectPath, status) => {
  if (mainWindow) {
    mainWindow.webContents.send('git:statusChanged', projectPath, status)
  }
})

// Window State
ipcMain.handle('window:isFullscreen', () => {
  return mainWindow?.isFullScreen() ?? false
})

ipcMain.handle('window:setUnsavedCount', (_event, count: number) => {
  unsavedFileCount = Number.isInteger(count) && count > 0 ? count : 0
})

ipcMain.handle('window:confirmCloseResult', (_event, discard: boolean) => {
  if (!closeConfirmation) return
  clearTimeout(closeConfirmation.fallback)
  const { resolve } = closeConfirmation
  closeConfirmation = null
  resolve(discard === true)
})

// AI Service
ipcMain.handle(
  'ai:sendMessage',
  async (
    _event,
    conversationId: string,
    messages: AIMessage[],
    projectPath?: string,
    database?: DbToolContext
  ) => {
    if (projectPath !== undefined) requireProjectRoot(projectPath)
    // The drawer's connection, when the renderer has one: it must be about the same project
    const db = database && database.projectPath === projectPath ? database : undefined
    await aiService.streamMessage(conversationId, messages, projectPath, db)
  }
)

ipcMain.handle('ai:cancelStream', (_event, conversationId: string) => {
  aiService.cancelStream(conversationId)
})

ipcMain.handle('ai:clearConversation', (_event, conversationId: string) => {
  aiService.clearConversation(conversationId)
})

ipcMain.handle('ai:testConnection', async () => {
  return await aiService.testConnection()
})

ipcMain.handle(
  'ai:chat',
  async (_event, messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>) => {
    checkRateLimit('ai:chat')
    return await aiService.chat(messages)
  }
)

ipcMain.handle('ai:proposeSql', async (_event, request: ProposeSqlRequest) => {
  checkRateLimit('ai:proposeSql')
  return await aiService.proposeSql(request)
})

ipcMain.handle('ai:resolveToolResult', (_event, toolCallId: string, result: ExecutionResult) => {
  aiService.resolveToolResult(toolCallId, result)
})

ipcMain.handle('ai:answerToolRequest', (_event, id: string, answer: ToolAnswer) => {
  aiService.answerToolRequest(id, answer)
})

ipcMain.handle('ai:openClaudeLogin', async () => aiService.openClaudeLogin())

ipcMain.handle(
  'ai:getCompletion',
  async (
    _event,
    request: {
      code: string
      cursorOffset: number
      language: string
      contextLines: number
      maxTokens: number
    }
  ) => {
    checkRateLimit('ai:complete')
    try {
      return await aiService.getCompletion(request)
    } catch (error) {
      logger.error('AI completion error:', error)
      return null
    }
  }
)

ipcMain.handle('ai:getModels', async (_event, provider: AIProvider, forceRefresh?: boolean) => {
  checkRateLimit('ai:getModels')
  return await aiService.getModelsForProvider(provider, forceRefresh)
})

ipcMain.handle('ai:getOllamaModels', async () => {
  return await aiService.getOllamaModels()
})

ipcMain.handle('ai:checkOllamaStatus', async () => {
  const settings = settingsService.getAll()
  const baseUrl = settings.ai?.ollamaBaseUrl || 'http://localhost:11434'
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 3000)
    const response = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal
    })
    clearTimeout(timeout)
    return { running: response.ok }
  } catch {
    return { running: false }
  }
})

ipcMain.handle('ai:checkClaudeCodeStatus', async () => {
  return aiService.checkClaudeCodeStatus()
})

// ============ Permissions IPC Handlers (macOS TCC) ============

ipcMain.handle('permissions:getStatus', () => {
  return {
    modalShown: settingsService.get('ai').claudeCodePermissions.modalShown,
    status: permissionsService.getCachedStatus(),
    paths: permissionsService.getProtectedPaths()
  }
})

ipcMain.handle('permissions:request', async (_event, folder: ProtectedFolder) => {
  return await permissionsService.requestFolderAccess(folder)
})

ipcMain.handle('permissions:markModalShown', () => {
  permissionsService.markModalShown()
})

ipcMain.handle('permissions:openSystemSettings', async () => {
  await permissionsService.openPrivacySettings()
})

// Assistant threads per project; ids are checked in the service before any path is built
ipcMain.handle('conversations:list', (_event, projectId: string) =>
  conversationService.list(projectId)
)
ipcMain.handle('conversations:load', (_event, projectId: string, id: string) =>
  conversationService.load(projectId, id)
)
ipcMain.handle('conversations:save', (_event, conversation: SavedConversation) => {
  checkRateLimit('conversations:save')
  return conversationService.save(conversation)
})
ipcMain.handle('conversations:remove', (_event, projectId: string, id: string) =>
  conversationService.remove(projectId, id)
)
ipcMain.handle('conversations:removeAll', (_event, projectId: string) =>
  conversationService.removeAll(projectId)
)

// Break glass: per project, time-boxed; the typed name is checked in the service
ipcMain.handle(
  'breakGlass:start',
  (_event, projectPath: string, minutes: number, typedName: string) => {
    requireProjectRoot(projectPath)
    return breakGlassService.start(projectPath, minutes, typedName)
  }
)
ipcMain.handle('breakGlass:extend', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return breakGlassService.extend(projectPath)
})
ipcMain.handle('breakGlass:end', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return breakGlassService.end(projectPath)
})
ipcMain.handle('breakGlass:status', () => breakGlassService.all())
ipcMain.handle('breakGlass:log', (_event, projectPath: string) => {
  requireProjectRoot(projectPath)
  return breakGlassLog.read(projectPath)
})
breakGlassService.on('changed', (change) => {
  if (mainWindow) {
    mainWindow.webContents.send('breakGlass:changed', change)
  }
})
breakGlassService.on('logFailed', (message) => {
  if (mainWindow) {
    mainWindow.webContents.send('breakGlass:logFailed', message)
  }
})

// Forward AI events to renderer
aiService.on('streamChunk', (chunk) => {
  if (mainWindow) {
    mainWindow.webContents.send('ai:streamChunk', chunk)
  }
})

aiService.on('streamError', (error) => {
  if (mainWindow) {
    mainWindow.webContents.send('ai:streamError', error)
  }
})

aiService.on('toolRequest', (request) => {
  if (mainWindow) {
    mainWindow.webContents.send('ai:toolRequest', request)
  }
})

aiService.on('toolRequestWithdrawn', (event) => {
  if (mainWindow) {
    mainWindow.webContents.send('ai:toolRequestWithdrawn', event)
  }
})

aiService.on('toolActivity', (activity) => {
  if (mainWindow) {
    mainWindow.webContents.send('ai:toolActivity', activity)
  }
})

// ============ Update IPC Handlers ============

ipcMain.handle('update:check', async () => {
  return await updateService.checkForUpdates()
})

ipcMain.handle('update:download', async () => {
  await updateService.downloadUpdate()
})

ipcMain.handle('update:install', () => {
  updateService.quitAndInstall()
})

ipcMain.handle('update:getStatus', () => {
  return updateService.getStatus()
})

// ============ App Lifecycle ============

// A second launch quits here and brings this one's window forward
const isPrimaryInstance = claimSingleInstance(app, () => mainWindow)

app.whenReady().then(() => {
  if (!isPrimaryInstance) return
  electronApp.setAppUserModelId('com.laradebug')

  // Async PHP path resolution (non-blocking, replaces execSync)
  initPhpPath().catch(() => {
    /* fallback to 'php' */
  })

  // Note: Removed optimizer.watchWindowShortcuts() to prevent Cmd+R from reloading
  // We use Cmd+R for "Run Code" instead

  // Set dock icon on macOS (especially needed for dev mode)
  if (process.platform === 'darwin') {
    const dockIconPath = is.dev
      ? join(__dirname, '../../resources/icon.png')
      : join(process.resourcesPath, 'icon.png')
    if (existsSync(dockIconPath)) {
      try {
        app.dock?.setIcon(dockIconPath)
      } catch (err) {
        logger.warn('Failed to set dock icon:', err)
      }
    } else {
      logger.warn('Dock icon not found:', dockIconPath)
    }
  }

  createTray()
  createWindow()
  createMenu()

  // The old snippets.json becomes files under everywhere, once; the window refreshes its list
  void snippetFiles
    .convertLegacy(join(app.getPath('userData'), 'snippets.json'))
    .then((done) => {
      if (done) mainWindow?.webContents.send('snippets:converted', done.converted)
    })
    .catch((e) => logger.warn('Snippet conversion failed; will retry next start:', e))

  // Register global shortcut Cmd+Shift+L to show/focus the app
  globalShortcut.register('CommandOrControl+Shift+L', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) {
        mainWindow.restore()
      }
      mainWindow.show()
      mainWindow.focus()
    } else {
      createWindow()
    }
    // Also show in dock on macOS if hidden
    if (process.platform === 'darwin') {
      app.dock?.show()
    }
  })

  // Auto-start Debugger server based on settings
  const settings = settingsService.getAll()
  if (settings.rayAutoStart) {
    debuggerService.startServer(settings.rayPort).then((result) => {
      if (result.success) {
        logger.info(`Debugger server auto-started on port ${settings.rayPort}`)
      } else {
        logger.error('Failed to auto-start Debugger server:', result.error)
        // Notify renderer about the failure - it will show a styled modal
        if (result.error?.includes('already in use')) {
          mainWindow?.webContents.send('ray:portConflict', { port: settings.rayPort })
        }
        mainWindow?.webContents.send('ray:status', { running: false, error: result.error })
      }
    })
  } else {
    logger.debug('Debugger auto-start disabled in settings')
  }

  // Check if the user's selected AI model is still available from the provider
  if (settings.ai?.enabled) {
    const aiSettings = settings.ai
    const provider = aiSettings.provider
    // Only check if an API key is configured (or Ollama)
    const hasKey =
      provider === 'ollama' ||
      (provider === 'openai' && aiSettings.openaiApiKey) ||
      (provider === 'anthropic' && aiSettings.anthropicApiKey) ||
      (provider === 'google' && aiSettings.googleApiKey)

    if (hasKey && aiSettings.model) {
      // Run in background — don't block startup
      aiService
        .getModelsForProvider(provider)
        .then((result) => {
          if (
            result.available &&
            result.models.length > 0 &&
            !result.models.some((m) => m.id === aiSettings.model)
          ) {
            // Model not found — notify renderer
            mainWindow?.webContents.send('ai:modelDeprecated', {
              model: aiSettings.model,
              provider: provider
            })
            logger.warn(
              `AI model "${aiSettings.model}" not found in ${provider} model list. It may have been deprecated.`
            )
          }
        })
        .catch((err) => {
          logger.debug('Startup model check failed (non-critical):', err)
        })
    }
  }

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Stop all tinker sessions
  tinkerService.stopAllSessions()
  pailService.stopAll()
  sshTunnelService.closeAll()

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', (event) => {
  if (unsavedFileCount > 0 && !discardConfirmed) {
    event.preventDefault()
    askToDiscardUnsaved('quit').then((discard) => {
      if (!discard) return
      discardConfirmed = true
      app.quit()
    })
    return
  }

  // Unregister global shortcuts
  globalShortcut.unregisterAll()

  tinkerService.stopAllSessions()
  aiService.stop()
  debuggerService.stopServer()
  pailService.stopAll()
  sshTunnelService.closeAll()
  fileWatcherService.stopAll()
  gitService.cleanupAll()
})

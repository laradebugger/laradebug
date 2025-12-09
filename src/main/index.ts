import { app, shell, BrowserWindow, ipcMain, dialog } from 'electron'
import { join } from 'path'
import { electronApp, optimizer, is } from '@electron-toolkit/utils'
import { ProjectService } from './services/ProjectService'
import { TinkerService } from './services/TinkerService'
import { AutocompleteService } from './services/AutocompleteService'

// Initialize services
const projectService = new ProjectService()
const tinkerService = new TinkerService()
const autocompleteService = new AutocompleteService()

let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    show: false,
    autoHideMenuBar: true,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 15, y: 10 },
    backgroundColor: '#1a1a2e',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  // Load the app
  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

// ============ IPC Handlers ============

// Dialog
ipcMain.handle('dialog:selectDirectory', async () => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    title: 'Select Laravel Project'
  })

  if (result.canceled) {
    return null
  }

  return result.filePaths[0]
})

// Project Management
ipcMain.handle('project:validate', async (_event, path: string) => {
  return await projectService.validateProject(path)
})

ipcMain.handle('project:getRecent', () => {
  return projectService.getRecentProjects()
})

ipcMain.handle('project:add', (_event, project) => {
  projectService.addProject(project)
})

ipcMain.handle('project:remove', (_event, id: string) => {
  projectService.removeProject(id)
})

// Tinker Execution
ipcMain.handle('tinker:start', async (_event, projectPath: string) => {
  const sessionId = await tinkerService.startSession(projectPath)

  // Forward output events to renderer
  const outputHandler = (sid: string, output: string) => {
    if (sid === sessionId && mainWindow) {
      mainWindow.webContents.send('tinker:output', sid, output)
    }
  }

  const errorHandler = (sid: string, error: string) => {
    if (sid === sessionId && mainWindow) {
      mainWindow.webContents.send('tinker:error', sid, error)
    }
  }

  tinkerService.on('output', outputHandler)
  tinkerService.on('error', errorHandler)

  // Clean up listeners when session closes
  tinkerService.once('sessionClosed', (sid: string) => {
    if (sid === sessionId) {
      tinkerService.off('output', outputHandler)
      tinkerService.off('error', errorHandler)
    }
  })

  return sessionId
})

ipcMain.handle('tinker:execute', async (_event, sessionId: string, code: string) => {
  return await tinkerService.execute(sessionId, code)
})

ipcMain.handle('tinker:stop', async (_event, sessionId: string) => {
  await tinkerService.stopSession(sessionId)
})

// Autocomplete
ipcMain.handle('autocomplete:classes', async (_event, projectPath: string) => {
  return await autocompleteService.getProjectClasses(projectPath)
})

ipcMain.handle('autocomplete:methods', async (_event, className: string, projectPath: string) => {
  return await autocompleteService.getClassMethods(className, projectPath)
})

ipcMain.handle('autocomplete:functions', async (_event, projectPath: string) => {
  return await autocompleteService.getProjectFunctions(projectPath)
})

ipcMain.handle('autocomplete:facades', async (_event, projectPath: string) => {
  return await autocompleteService.getProjectFacades(projectPath)
})

// Snippets (placeholder - will implement in Phase 7)
ipcMain.handle('snippets:getAll', () => {
  return []
})

ipcMain.handle('snippets:save', (_event, _snippet) => {
  return { id: 0, title: '', code: '', tags: [], createdAt: new Date().toISOString() }
})

ipcMain.handle('snippets:delete', (_event, _id: number) => {
  // Placeholder
})

// ============ App Lifecycle ============

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.laravel-tinker-app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  createWindow()

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  // Stop all tinker sessions
  tinkerService.stopAllSessions()

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', () => {
  tinkerService.stopAllSessions()
})

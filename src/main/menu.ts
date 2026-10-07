import { Menu, app, BrowserWindow, MenuItemConstructorOptions } from 'electron'

/**
 * Safely sends an IPC message to the focused window.
 * Uses BrowserWindow.getFocusedWindow() to avoid "Object has been destroyed" errors
 * when windows are recreated (e.g., on macOS activate).
 */
function sendToFocusedWindow(channel: string, ...args: unknown[]): void {
  const win = BrowserWindow.getFocusedWindow()
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send(channel, ...args)
  }
}

export function buildMenuTemplate(): MenuItemConstructorOptions[] {
  const isMac = process.platform === 'darwin'

  const template: MenuItemConstructorOptions[] = [
    // App menu (macOS only)
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              {
                label: 'About Laradebug',
                click: () => {
                  sendToFocusedWindow('menu:showAbout')
                }
              },
              { type: 'separator' as const },
              {
                label: 'Preferences...',
                accelerator: 'CmdOrCtrl+,',
                click: () => {
                  sendToFocusedWindow('menu:showSettings')
                }
              },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const }
            ]
          }
        ]
      : []),

    // File menu
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Project...',
          accelerator: 'CmdOrCtrl+O',
          click: () => {
            sendToFocusedWindow('menu:openProject')
          }
        },
        {
          label: 'Switch Project...',
          accelerator: 'CmdOrCtrl+P',
          click: () => {
            sendToFocusedWindow('menu:switchProject')
          }
        },
        {
          label: 'Close Tab',
          accelerator: 'CmdOrCtrl+W',
          click: () => {
            sendToFocusedWindow('menu:closeTab')
          }
        },
        { type: 'separator' },
        {
          label: 'Next Tab',
          accelerator: 'Ctrl+Tab',
          click: () => {
            sendToFocusedWindow('menu:nextTab')
          }
        },
        {
          label: 'Previous Tab',
          accelerator: 'Ctrl+Shift+Tab',
          click: () => {
            sendToFocusedWindow('menu:prevTab')
          }
        },
        { type: 'separator' },
        ...(!isMac
          ? [
              {
                label: 'Preferences',
                accelerator: 'CmdOrCtrl+,',
                click: () => {
                  sendToFocusedWindow('menu:showSettings')
                }
              },
              { type: 'separator' as const }
            ]
          : []),
        isMac ? { role: 'close' as const } : { role: 'quit' as const }
      ]
    },

    // Edit menu
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' as const },
        { role: 'redo' as const },
        { type: 'separator' as const },
        { role: 'cut' as const },
        { role: 'copy' as const },
        { role: 'paste' as const },
        ...(isMac
          ? [
              { role: 'pasteAndMatchStyle' as const },
              { role: 'delete' as const },
              { role: 'selectAll' as const }
            ]
          : [
              { role: 'delete' as const },
              { type: 'separator' as const },
              { role: 'selectAll' as const }
            ])
      ]
    },

    // Code menu
    {
      label: 'Code',
      submenu: [
        {
          label: 'Run Code',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            sendToFocusedWindow('menu:execute')
          }
        },
        {
          label: 'Clear Output',
          accelerator: 'Ctrl+L',
          click: () => {
            sendToFocusedWindow('menu:clearOutput')
          }
        },
        {
          label: 'Clear All Panels',
          accelerator: 'Ctrl+Shift+L',
          click: () => {
            sendToFocusedWindow('menu:clearAllPanels')
          }
        },
        { type: 'separator' },
        {
          // Saves the open file or snippet tab; the Tinker editor is not a file, so nothing happens there
          label: 'Save',
          accelerator: 'CmdOrCtrl+S',
          click: () => {
            sendToFocusedWindow('menu:save')
          }
        },
        {
          label: 'Search Files...',
          accelerator: 'CmdOrCtrl+Shift+F',
          click: () => {
            sendToFocusedWindow('menu:searchFiles')
          }
        },
        {
          label: 'Search Snippets...',
          accelerator: 'CmdOrCtrl+Shift+S',
          click: () => {
            sendToFocusedWindow('menu:searchSnippets')
          }
        }
      ]
    },

    // View menu
    {
      label: 'View',
      submenu: [
        {
          label: 'Command Palette...',
          accelerator: 'CmdOrCtrl+K',
          click: () => {
            sendToFocusedWindow('menu:commandPalette')
          }
        },
        { type: 'separator' },
        {
          label: 'Focus Editor',
          accelerator: 'CmdOrCtrl+E',
          click: () => {
            sendToFocusedWindow('menu:focusEditor')
          }
        },
        {
          label: 'Focus Output',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => {
            sendToFocusedWindow('menu:focusOutput')
          }
        },
        {
          label: 'Toggle Assistant',
          accelerator: 'CmdOrCtrl+J',
          click: () => {
            sendToFocusedWindow('menu:assistant', 'toggle')
          }
        },
        {
          label: 'Auto Layout',
          accelerator: 'CmdOrCtrl+Shift+A',
          click: () => {
            sendToFocusedWindow('menu:autoLayout')
          }
        },
        { type: 'separator' as const },
        { role: 'toggleDevTools' as const },
        { type: 'separator' as const },
        { role: 'resetZoom' as const },
        { role: 'zoomIn' as const },
        { role: 'zoomOut' as const },
        { type: 'separator' as const },
        { role: 'togglefullscreen' as const }
      ]
    },

    // Database menu: the drawer and its tabs
    {
      label: 'Database',
      submenu: [
        {
          label: 'Toggle Drawer',
          accelerator: 'CmdOrCtrl+Shift+D',
          click: () => {
            sendToFocusedWindow('menu:database', 'toggle')
          }
        },
        {
          label: 'Find Table',
          accelerator: 'CmdOrCtrl+T',
          click: () => {
            sendToFocusedWindow('menu:database', 'findTable')
          }
        },
        {
          label: 'New SQL Tab',
          accelerator: 'CmdOrCtrl+Shift+T',
          click: () => {
            sendToFocusedWindow('menu:database', 'newSql')
          }
        }
      ]
    },

    // Window menu
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' as const },
        { role: 'zoom' as const },
        ...(isMac
          ? [{ type: 'separator' as const }, { role: 'front' as const }]
          : [{ role: 'close' as const }])
      ]
    },

    // Help menu
    {
      label: 'Help',
      submenu: [
        {
          label: 'Keyboard Shortcuts',
          accelerator: 'CmdOrCtrl+I',
          click: () => {
            sendToFocusedWindow('menu:showShortcuts')
          }
        },
        { type: 'separator' },
        {
          label: 'Laravel Documentation',
          click: async () => {
            const { shell } = require('electron')
            await shell.openExternal('https://laravel.com/docs')
          }
        }
      ]
    }
  ]

  return template
}

export function createMenu(): void {
  const menu = Menu.buildFromTemplate(buildMenuTemplate())
  Menu.setApplicationMenu(menu)
}

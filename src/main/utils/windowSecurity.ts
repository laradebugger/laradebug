import type { WebPreferences } from 'electron'

/**
 * The window's renderer runs in Chromium's sandbox: no Node, no direct file or process access.
 * Everything with access (PHP, Claude Code, files, git, the debugger ports) runs in main and is
 * reached through the preload's `window.electronAPI`. A sandboxed preload can only
 * `require('electron')` (Electron 45 also removed `Buffer` and `setImmediate` there), which
 * `sandboxGuard.test.ts` checks.
 */
export function secureWebPreferences(preload: string): WebPreferences {
  return {
    preload,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false
  }
}

import { describe, it, expect, vi } from 'vitest'
import type { MenuItemConstructorOptions } from 'electron'

vi.mock('electron', () => ({
  app: { name: 'Laradebug', getVersion: () => '0.0.0' },
  Menu: { buildFromTemplate: (t: unknown) => t, setApplicationMenu: vi.fn() },
  BrowserWindow: { getFocusedWindow: () => null },
  shell: { openExternal: vi.fn() }
}))

import { buildMenuTemplate } from '../menu'

function flat(items: MenuItemConstructorOptions[]): MenuItemConstructorOptions[] {
  return items.flatMap((i) => [
    i,
    ...(Array.isArray(i.submenu) ? flat(i.submenu as MenuItemConstructorOptions[]) : [])
  ])
}

describe('menu', () => {
  it('exposes the palette shortcuts', () => {
    const items = flat(buildMenuTemplate())
    const byLabel = (l: string) => items.find((i) => i.label === l)
    expect(byLabel('Search Files...')?.accelerator).toBe('CmdOrCtrl+Shift+F')
    expect(byLabel('Switch Project...')?.accelerator).toBe('CmdOrCtrl+P')
    expect(byLabel('Search Snippets...')?.accelerator).toBe('CmdOrCtrl+Shift+S')
  })

  it('gives ⌘K to the palette and the clears to Control-L', () => {
    const items = flat(buildMenuTemplate())
    const byLabel = (l: string) => items.find((i) => i.label === l)
    expect(byLabel('Command Palette...')?.accelerator).toBe('CmdOrCtrl+K')
    expect(byLabel('Clear Output')?.accelerator).toBe('Ctrl+L')
    expect(byLabel('Clear All Panels')?.accelerator).toBe('Ctrl+Shift+L')
    expect(byLabel('Auto Layout')?.accelerator).toBe('CmdOrCtrl+Shift+A')
  })
})

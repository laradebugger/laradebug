import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { nextTick } from 'vue'
import { useSettingsStore, DEFAULT_SETTINGS } from './settingsStore'

let dark = true
const listeners: Array<() => void> = []
function mockMedia() {
  window.matchMedia = vi.fn(() => ({
    get matches() {
      return dark
    },
    addEventListener: (_: string, fn: () => void) => listeners.push(fn),
    removeEventListener: () => {}
  })) as never
}

describe('the theme setting', () => {
  beforeEach(() => {
    dark = true
    listeners.length = 0
    mockMedia()
    setActivePinia(createPinia())
  })

  it('a new install follows the system', () => {
    expect(DEFAULT_SETTINGS.theme).toBe('system')
  })
  it('dark and light are themselves; system follows macOS, live', async () => {
    const s = useSettingsStore()
    s.settings.theme = 'light'
    expect(s.resolvedTheme).toBe('light')
    s.settings.theme = 'system'
    expect(s.resolvedTheme).toBe('dark')
    dark = false
    listeners.forEach((fn) => fn())
    await nextTick()
    expect(s.resolvedTheme).toBe('light')
  })
})

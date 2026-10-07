import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { appThemes } from './app'
import { useTheme } from '../composables/useTheme'
import { useSettingsStore } from '../stores/settingsStore'

describe('status tokens', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('has an info colour in both themes', () => {
    expect(appThemes.dark.info).toBe('#60a5fa')
    expect(appThemes.light.info).toBe('#1d4ed8')
  })

  it('applies --info-color to the document root', () => {
    useTheme().applyTheme('dark')
    expect(document.documentElement.style.getPropertyValue('--info-color')).toBe('#60a5fa')
  })
  it('has a logo colour: white in dark, the brand red in light, applied as --logo-color', () => {
    expect(appThemes.dark.logo).toBe('#fafafa')
    expect(appThemes.light.logo).toBe('#FF4A12')
    useTheme().applyTheme('light')
    expect(document.documentElement.style.getPropertyValue('--logo-color')).toBe('#FF4A12')
  })
  it('applies the shared panel header height as --panel-header', () => {
    useTheme().applyTheme('dark')
    expect(document.documentElement.style.getPropertyValue('--panel-header')).toBe('34px')
  })
  it('applies the new tokens as CSS variables', () => {
    useTheme().applyTheme('light')
    const css = (n: string) => document.documentElement.style.getPropertyValue(n)
    expect(css('--edge-color')).toBe('#8a8a93')
    expect(css('--query-color')).toBe('#7e22ce')
    expect(css('--hl-key')).toBe('#854d0e')
    expect(css('--hl-meta')).toBe('#62626b')
    useTheme().applyTheme('dark')
    expect(css('--dump-color')).toBe('#22d3ee')
  })
  it('applies the resolved theme, so System paints as macOS says', () => {
    const s = useSettingsStore()
    s.settings.theme = 'system'
    useTheme().watchTheme()
    expect(document.documentElement.classList.contains(s.resolvedTheme)).toBe(true)
  })
})

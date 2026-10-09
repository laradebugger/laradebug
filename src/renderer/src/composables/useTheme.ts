/**
 * Theme Composable
 * Manages application-wide theming including CSS variables and Monaco editor themes
 */
import { watch } from 'vue'
import { useSettingsStore } from '../stores/settingsStore'
import { appThemes } from '../themes/app'
import { monacoThemes, getMonacoThemeName } from '../themes/monaco'
import type { ThemeMode, AppThemeColors, MonacoTheme } from '../themes/types'
import { PANEL_HEADER_PX } from '../utils/panelHeader'

export function useTheme() {
  const settingsStore = useSettingsStore()

  /**
   * Apply theme CSS variables to the document root
   */
  function applyTheme(mode: ThemeMode): void {
    const theme = appThemes[mode]
    const root = document.documentElement

    // Apply background CSS variables
    root.style.setProperty('--bg-primary', theme.bgPrimary)
    root.style.setProperty('--bg-secondary', theme.bgSecondary)
    root.style.setProperty('--bg-tertiary', theme.bgTertiary)
    root.style.setProperty('--bg-hover', theme.bgHover)
    root.style.setProperty('--bg-active', theme.bgActive)

    // Apply text CSS variables
    root.style.setProperty('--text-primary', theme.textPrimary)
    root.style.setProperty('--text-secondary', theme.textSecondary)
    root.style.setProperty('--text-muted', theme.textMuted)

    // Apply border CSS variables
    root.style.setProperty('--border-color', theme.border)
    root.style.setProperty('--border-hover', theme.borderHover)

    // Apply accent CSS variables
    root.style.setProperty('--accent-color', theme.accent)
    root.style.setProperty('--accent-hover', theme.accentHover)
    root.style.setProperty('--accent-pressed', theme.accentPressed)
    root.style.setProperty('--focus-halo', theme.focusHalo)
    root.style.setProperty('--accent-text', theme.accentText)
    root.style.setProperty('--logo-color', theme.logo)
    root.style.setProperty('--panel-header', `${PANEL_HEADER_PX}px`)

    // Apply status CSS variables
    root.style.setProperty('--success-color', theme.success)
    root.style.setProperty('--error-color', theme.error)
    root.style.setProperty('--warning-color', theme.warning)
    root.style.setProperty('--info-color', theme.info)
    root.style.setProperty('--edge-color', theme.edge)

    // Panel identity and value colouring
    root.style.setProperty('--query-color', theme.query)
    root.style.setProperty('--request-color', theme.request)
    root.style.setProperty('--log-color', theme.log)
    root.style.setProperty('--dump-color', theme.dump)
    root.style.setProperty('--hl-key', theme.hlKey)
    root.style.setProperty('--hl-string', theme.hlString)
    root.style.setProperty('--hl-number', theme.hlNumber)
    root.style.setProperty('--hl-class', theme.hlClass)
    root.style.setProperty('--hl-const', theme.hlConst)
    root.style.setProperty('--hl-keyword', theme.hlKeyword)
    root.style.setProperty('--hl-link', theme.hlLink)
    root.style.setProperty('--hl-meta', theme.hlMeta)
    root.style.setProperty('--accent-soft-pct', `${Math.round(theme.accentSoftPct * 100)}%`)

    // Apply scrollbar CSS variables
    root.style.setProperty('--scrollbar-track', theme.scrollbarTrack)
    root.style.setProperty('--scrollbar-thumb', theme.scrollbarThumb)
    root.style.setProperty('--scrollbar-thumb-hover', theme.scrollbarThumbHover)

    // Set theme class on document for component styling
    root.classList.remove('dark', 'light')
    root.classList.add(mode)
  }

  /**
   * Get the Monaco theme object for a given mode
   */
  function getMonacoTheme(mode: ThemeMode): MonacoTheme {
    return monacoThemes[mode]
  }

  /**
   * Get the current theme colors
   */
  function getThemeColors(mode: ThemeMode): AppThemeColors {
    return appThemes[mode]
  }

  /**
   * Initialize theme - applies current theme immediately
   */
  function initTheme(): void {
    applyTheme(settingsStore.resolvedTheme)
  }

  /**
   * Watch for theme changes and apply automatically
   */
  function watchTheme(): void {
    watch(
      () => settingsStore.resolvedTheme,
      (newTheme) => applyTheme(newTheme),
      { immediate: true }
    )
  }

  return {
    applyTheme,
    initTheme,
    watchTheme,
    getMonacoTheme,
    getMonacoThemeName,
    getThemeColors,
    currentTheme: () => settingsStore.resolvedTheme
  }
}

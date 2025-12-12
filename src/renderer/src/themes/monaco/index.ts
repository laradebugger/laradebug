/**
 * Monaco Theme Exports
 */
import type { MonacoTheme, ThemeMode } from '../types'
import { monacoDarkTheme } from './dark'
import { monacoLightTheme } from './light'

export const monacoThemes: Record<ThemeMode, MonacoTheme> = {
  dark: monacoDarkTheme,
  light: monacoLightTheme,
}

export function getMonacoThemeName(mode: ThemeMode): string {
  return mode === 'dark' ? 'tinker-dark' : 'tinker-light'
}

export { monacoDarkTheme, monacoLightTheme }

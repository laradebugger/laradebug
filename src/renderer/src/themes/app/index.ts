/**
 * App Theme Exports
 */
import type { AppThemeColors, ThemeMode } from '../types'
import { darkTheme } from './dark'
import { lightTheme } from './light'

export const appThemes: Record<ThemeMode, AppThemeColors> = {
  dark: darkTheme,
  light: lightTheme,
}

export { darkTheme, lightTheme }

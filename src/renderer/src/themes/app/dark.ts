/**
 * App Dark Theme
 */
import type { AppThemeColors } from '../types'
import { zinc, amber, status } from '../colors'

export const darkTheme: AppThemeColors = {
  // Backgrounds
  bgPrimary: zinc[950],
  bgSecondary: zinc[900],
  bgTertiary: zinc[800],
  bgHover: zinc[800],
  bgActive: zinc[700],

  // Text
  textPrimary: zinc[50],
  textSecondary: zinc[400],
  textMuted: zinc[500],

  // Borders
  border: zinc[800],
  borderHover: zinc[700],

  // Accent
  accent: amber[400],
  accentHover: amber[300],
  accentText: zinc[900],
  logo: zinc[50],

  // Status
  success: status.success.dark,
  error: status.error.dark,
  warning: status.warning.dark,
  info: status.info.dark,

  // Scrollbar
  scrollbarTrack: zinc[900],
  scrollbarThumb: zinc[700],
  scrollbarThumbHover: zinc[600]
}

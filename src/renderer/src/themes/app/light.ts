/**
 * App Light Theme
 */
import type { AppThemeColors } from '../types'
import { zinc, amber, status } from '../colors'

export const lightTheme: AppThemeColors = {
  // Backgrounds
  bgPrimary: '#ffffff', // content: panels, the editor
  bgSecondary: zinc[100], // chrome: bars, headers, the sidebar, cards
  bgTertiary: zinc[200], // chips, bubbles, the active row
  bgHover: zinc[200],
  bgActive: zinc[300],

  // Text
  textPrimary: zinc[900],
  textSecondary: zinc[600],
  textMuted: zinc[500],

  // Borders
  border: zinc[300],
  borderHover: zinc[400],

  // Accent
  accent: amber[600],
  accentHover: amber[500],
  accentText: '#ffffff',
  logo: '#FF4A12',

  // Status
  success: status.success.light,
  error: status.error.light,
  warning: status.warning.light,
  info: status.info.light,

  // Scrollbar
  scrollbarTrack: zinc[200],
  scrollbarThumb: zinc[400],
  scrollbarThumbHover: zinc[500]
}

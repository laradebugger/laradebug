/**
 * App Light Theme
 */
import type { AppThemeColors } from '../types'
import { zinc, status } from '../colors'

export const lightTheme: AppThemeColors = {
  // Backgrounds
  bgPrimary: '#ffffff', // content: panels, the editor
  bgSecondary: '#f5f5f5', // chrome: bars, headers, the sidebar, cards (Mist)
  bgTertiary: '#e7e7e9', // chips, bubbles, the active row
  bgHover: '#ececee',
  bgActive: zinc[200],

  // Text
  textPrimary: zinc[900],
  textSecondary: zinc[600],
  textMuted: '#62626b',

  // Borders
  border: zinc[200],
  borderHover: zinc[300],
  edge: '#8a8a93',

  // Accent
  accent: zinc[900], // ink: amber appears in light only as a warning
  accentHover: '#09090b', // the inverse of dark: ink toward black
  accentPressed: '#000000',
  focusHalo: 'rgba(24,24,27,.16)',
  accentText: '#ffffff',
  logo: '#FF4A12',

  // Status
  success: status.success.light,
  error: status.error.light,
  warning: status.warning.light,
  info: status.info.light,

  // Panel identity
  query: '#7e22ce',
  request: '#1d4ed8',
  log: '#c2410c',
  dump: '#155e75',

  // Value colouring
  hlKey: '#854d0e',
  hlString: '#065f46',
  hlNumber: '#9a3412',
  hlClass: '#155e75',
  hlConst: '#b91c1c',
  hlKeyword: '#7e22ce',
  hlLink: '#1d4ed8',
  hlMeta: '#62626b',
  // Ink tints darken fast: past 6% the value colours on a selected row drop under AA
  accentSoftPct: 0.06,

  // Scrollbar
  scrollbarTrack: '#ececee',
  scrollbarThumb: '#c4c4ca',
  scrollbarThumbHover: zinc[400]
}

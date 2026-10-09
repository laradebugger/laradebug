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
  textMuted: '#909099', // zinc-500 failed AA on the chrome and chips

  // Borders
  border: zinc[800],
  borderHover: zinc[700],
  edge: '#64646c',

  // Accent
  accent: amber[400],
  accentHover: '#ffd000', // the primary button moves toward more colour
  accentPressed: '#ffd84f',
  focusHalo: 'rgba(251,191,36,.28)',
  accentText: zinc[900],
  logo: zinc[50],

  // Status
  success: status.success.dark,
  error: status.error.dark,
  warning: status.warning.dark,
  info: status.info.dark,

  // Panel identity
  query: '#c084fc',
  request: '#60a5fa',
  log: '#fb923c',
  dump: '#22d3ee',

  // Value colouring
  hlKey: '#fbbf24',
  hlString: '#34d399',
  hlNumber: '#fb923c',
  hlClass: '#22d3ee',
  hlConst: '#f87171',
  hlKeyword: '#c084fc',
  hlLink: '#60a5fa',
  hlMeta: '#909099',
  accentSoftPct: 0.1,

  // Scrollbar
  scrollbarTrack: zinc[900],
  scrollbarThumb: zinc[700],
  scrollbarThumbHover: zinc[600]
}

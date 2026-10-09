/**
 * Theme type definitions
 */

export type ThemeMode = 'dark' | 'light'

export interface MonacoTokenRule {
  token: string
  foreground?: string
  fontStyle?: string
}

export interface MonacoTheme {
  base: 'vs' | 'vs-dark'
  inherit: boolean
  rules: MonacoTokenRule[]
  colors: Record<string, string>
}

export interface AppThemeColors {
  // Backgrounds
  bgPrimary: string
  bgSecondary: string
  bgTertiary: string
  bgHover: string
  bgActive: string

  // Text
  textPrimary: string
  textSecondary: string
  textMuted: string

  // Borders
  border: string
  borderHover: string
  edge: string // input, select and filter outlines (3:1 on content and chrome)

  // Accent
  accent: string
  accentHover: string
  accentPressed: string // the primary button pressed: one step past its hover
  focusHalo: string // the soft ring around the keyboard focus outline
  accentText: string
  logo: string // the LD mark: white in dark, the brand red in light

  // Status
  success: string
  error: string
  warning: string
  info: string

  // Panel identity
  query: string
  request: string
  log: string
  dump: string

  // Value colouring (dumps, JSON, previews, detail views)
  hlKey: string
  hlString: string
  hlNumber: string
  hlClass: string
  hlConst: string
  hlKeyword: string
  hlLink: string
  hlMeta: string

  // How strong the accent tint under a selected or traced row is (0–1); text reads on top of it
  accentSoftPct: number

  // Scrollbar
  scrollbarTrack: string
  scrollbarThumb: string
  scrollbarThumbHover: string
}

export interface AppTheme {
  mode: ThemeMode
  colors: AppThemeColors
  monaco: MonacoTheme
}

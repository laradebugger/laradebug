/**
 * Shared color palette for themes
 */

// Zinc palette (neutral grays)
export const zinc = {
  50: '#fafafa',
  100: '#f4f4f5',
  200: '#e4e4e7',
  300: '#d4d4d8',
  400: '#a1a1aa',
  500: '#71717a',
  600: '#52525b',
  700: '#3f3f46',
  800: '#27272a',
  900: '#18181b',
  950: '#09090b'
}

// Amber palette (accent color)
export const amber = {
  300: '#fcd34d',
  400: '#fbbf24',
  500: '#f59e0b',
  600: '#d97706',
  700: '#b45309'
}

// Status colors
export const status = {
  success: {
    dark: '#22c55e',
    light: '#15803d'
  },
  error: {
    dark: '#f87171',
    light: '#b91c1c'
  },
  warning: {
    dark: '#f59e0b',
    light: '#c2410c'
  },
  info: {
    dark: '#60a5fa',
    light: '#1d4ed8'
  }
}

// Syntax highlighting colors - dark mode
export const syntaxDark = {
  comment: '#8b929e',
  variable: '#f87171',
  type: '#38bdf8',
  function: '#fb923c',
  keyword: '#c084fc',
  number: '#fbbf24',
  string: '#4ade80',
  operator: '#94a3b8',
  delimiter: '#909099'
}

// Syntax highlighting colors - light mode (each 4.5:1 or more on white and the #f5f5f5 chrome)
export const syntaxLight = {
  comment: '#5f6672',
  variable: '#b91c1c',
  type: '#0369a1',
  function: '#9a3412',
  keyword: '#7e22ce',
  number: '#a16207',
  string: '#15803d',
  operator: '#475569',
  delimiter: '#62626b'
}

import { describe, it, expect } from 'vitest'
import { appThemes } from './app'
import { syntaxDark, syntaxLight } from './colors'
import { contrast, over } from './contrast'
import { monacoThemes } from './monaco'
import type { AppThemeColors, ThemeMode } from './types'

const SURFACES = ['bgPrimary', 'bgSecondary', 'bgTertiary'] as const
const TEXT = ['textPrimary', 'textSecondary', 'textMuted'] as const
// Status and panel colours sit on content and chrome; on a chip they would need a darker step
// (light success, warning, log and dump reach only 4.1–4.3 on #e7e7e9), so chips carry them only
// as a soft fill, and the guard refuses status text on theme-bg-tertiary
const STATUS = ['success', 'error', 'warning', 'info', 'query', 'request', 'log', 'dump'] as const
const HL = [
  'hlKey',
  'hlString',
  'hlNumber',
  'hlClass',
  'hlConst',
  'hlKeyword',
  'hlLink',
  'hlMeta'
] as const

function failures(mode: ThemeMode): string[] {
  const t = appThemes[mode] as AppThemeColors
  const syntax = mode === 'dark' ? syntaxDark : syntaxLight
  const out: string[] = []
  const need = (label: string, fg: string, bg: string, min: number) => {
    const r = contrast(fg, bg)
    if (r < min) out.push(`${mode}: ${label} ${fg} on ${bg} = ${r.toFixed(2)} (needs ${min})`)
  }
  for (const k of TEXT) for (const s of SURFACES) need(`${k} on ${s}`, t[k], t[s], 4.5)
  for (const s of ['bgPrimary', 'bgSecondary'] as const) {
    for (const k of STATUS) need(`${k} on ${s}`, t[k], t[s], 4.5)
    need(`accent on ${s}`, t.accent, t[s], 4.5)
    need(`edge on ${s}`, t.edge, t[s], 3)
    for (const k of HL) need(`${k} on ${s}`, t[k], t[s], 4.5)
    for (const [k, v] of Object.entries(syntax)) need(`syntax.${k} on ${s}`, v, t[s], 4.5)
  }
  need('accentText on accent', t.accentText, t.accent, 4.5)
  need('accentText on accentHover', t.accentText, t.accentHover, 4.5)
  need('accentText on accentPressed', t.accentText, t.accentPressed, 4.5)
  const soft = (c: string) => over(c, t.bgSecondary, 0.12)
  for (const k of ['success', 'error', 'warning', 'info', 'accent', 'query'] as const)
    need(`textPrimary on ${k} soft`, t.textPrimary, soft(t[k]), 4.5)
  for (const k of ['error', 'info', 'accent', 'query'] as const)
    need(`${k} on its soft`, t[k], soft(t[k]), 4.5)
  for (const k of ['success', 'warning'] as const)
    need(`${k} icon on its soft`, t[k], soft(t[k]), 3)
  // The accent tint under a selected row, an edited cell or a traced row: everything that reads on it
  for (const s of ['bgPrimary', 'bgSecondary'] as const) {
    const tint = over(t.accent, t[s], t.accentSoftPct)
    for (const k of [...TEXT, ...HL, 'error', 'info', 'query', 'request'] as const)
      need(`${k} on the accent tint over ${s}`, t[k], tint, 4.5)
  }
  return out
}

describe('contrast (WCAG AA)', () => {
  it('computes the WCAG ratio', () => {
    expect(contrast('#ffffff', '#000000')).toBeCloseTo(21, 1)
    expect(contrast('#71717a', '#18181b')).toBeCloseTo(3.67, 1)
  })
  it('lays a colour over a surface', () => {
    expect(over('#000000', '#ffffff', 0.5)).toBe('#808080')
  })
  it('every pair passes in dark', () => expect(failures('dark')).toEqual([]))
  it('every pair passes in light', () => expect(failures('light')).toEqual([]))
})

describe('the values from the spec', () => {
  it('buttons: the primary moves toward more colour, the focus halo is the accent', () => {
    expect(appThemes.dark).toMatchObject({
      accent: '#fbbf24',
      accentHover: '#ffd000',
      accentPressed: '#ffd84f',
      focusHalo: 'rgba(251,191,36,.28)'
    })
    expect(appThemes.light).toMatchObject({
      accent: '#18181b',
      accentHover: '#09090b',
      accentPressed: '#000000',
      focusHalo: 'rgba(24,24,27,.16)'
    })
  })

  it('dark keeps its colours except muted, error and the edge', () => {
    expect(appThemes.dark).toMatchObject({
      bgPrimary: '#09090b',
      bgSecondary: '#18181b',
      bgTertiary: '#27272a',
      bgHover: '#27272a',
      bgActive: '#3f3f46',
      textPrimary: '#fafafa',
      textSecondary: '#a1a1aa',
      textMuted: '#909099',
      border: '#27272a',
      borderHover: '#3f3f46',
      edge: '#64646c',
      accent: '#fbbf24',
      accentHover: '#ffd000',
      accentText: '#18181b',
      success: '#22c55e',
      error: '#f87171',
      warning: '#f59e0b',
      info: '#60a5fa',
      query: '#c084fc',
      request: '#60a5fa',
      log: '#fb923c',
      dump: '#22d3ee',
      hlKey: '#fbbf24',
      hlString: '#34d399',
      hlNumber: '#fb923c',
      hlClass: '#22d3ee',
      hlConst: '#f87171',
      hlKeyword: '#c084fc',
      hlLink: '#60a5fa',
      hlMeta: '#909099',
      accentSoftPct: 0.1
    })
  })
  it('light is Mist · ink', () => {
    expect(appThemes.light).toMatchObject({
      bgPrimary: '#ffffff',
      bgSecondary: '#f5f5f5',
      bgTertiary: '#e7e7e9',
      bgHover: '#ececee',
      bgActive: '#e4e4e7',
      textPrimary: '#18181b',
      textSecondary: '#52525b',
      textMuted: '#62626b',
      border: '#e4e4e7',
      borderHover: '#d4d4d8',
      edge: '#8a8a93',
      accent: '#18181b',
      accentHover: '#09090b',
      accentText: '#ffffff',
      logo: '#FF4A12',
      success: '#15803d',
      error: '#b91c1c',
      warning: '#c2410c',
      info: '#1d4ed8',
      query: '#7e22ce',
      request: '#1d4ed8',
      log: '#c2410c',
      dump: '#155e75',
      hlKey: '#854d0e',
      hlString: '#065f46',
      hlNumber: '#9a3412',
      hlClass: '#155e75',
      hlConst: '#b91c1c',
      hlKeyword: '#7e22ce',
      hlLink: '#1d4ed8',
      hlMeta: '#62626b',
      accentSoftPct: 0.06
    })
  })
  it('syntax colours as in the spec', () => {
    expect(syntaxDark).toMatchObject({
      comment: '#8b929e',
      delimiter: '#909099',
      variable: '#f87171'
    })
    expect(syntaxLight).toEqual({
      comment: '#5f6672',
      variable: '#b91c1c',
      type: '#0369a1',
      function: '#9a3412',
      keyword: '#7e22ce',
      number: '#a16207',
      string: '#15803d',
      operator: '#475569',
      delimiter: '#62626b'
    })
  })

  describe('editor line numbers', () => {
    it('the current line number stands out from the others in both themes', () => {
      for (const mode of ['dark', 'light'] as const) {
        const c = monacoThemes[mode].colors
        const bg = appThemes[mode].bgPrimary
        const gap =
          contrast(c['editorLineNumber.activeForeground'], bg) /
          contrast(c['editorLineNumber.foreground'], bg)
        expect(gap, mode).toBeGreaterThan(1.8)
      }
    })
  })
})

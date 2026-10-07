import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

// happy-dom gives import.meta.url a non-file scheme; the tests run from the repo root
const ROOT = resolve(process.cwd(), 'src/renderer/src')
const SKIP_DIRS = ['themes']
const SKIP_FILES = ['utils/fileIcons.ts', 'utils/icon_associations.json']

/** Exact tokens a file may keep, each with its reason. */
const ALLOWED: Record<string, string[]> = {
  // The dim behind a modal is black in both themes: a shade, not a theme colour
  'components/UI/BaseModal.vue': ['bg-black'],
  // Search matches: the found text's own colour stays on top of a strong mark, as the global mark does
  'components/Database/renderers/JsonRenderer.vue': [
    'color-mix(in srgb, var(--accent-color) 35%',
    'color-mix(in srgb, var(--accent-color) 50%'
  ],
  // A border and a hover glow, not fills under text
  'components/Database/CellEditor.vue': ['color-mix(in srgb, var(--accent-color) 45%'],
  'components/Mosaic/Mosaic.vue': ['color-mix(in srgb, var(--accent-color) 20%'],
  // The current setup step's ring: around the pill, not under text
  'components/Onboarding/OnboardingWizard.vue': ['color-mix(in srgb, var(--accent-color) 25%'],
  'components/Database/renderers/HighlightedText.vue': [
    'color-mix(in srgb, var(--accent-color) 35%',
    'color-mix(in srgb, var(--accent-color) 50%'
  ]
}

const HUES =
  'red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|slate|gray|zinc|neutral|stone'
const RULES: Array<[string, RegExp]> = [
  [
    'palette class',
    new RegExp(
      `(?<![\\w-])(?:[a-z-]+:)*(?:text|bg|border(?:-[lrtbxy])?|ring|fill|stroke|outline|divide|decoration|from|via|to|placeholder|caret|shadow)-(?:${HUES})-\\d{2,3}(?:/\\d+)?(?![\\w-])`,
      'g'
    )
  ],
  [
    'white/black class',
    /(?<![\w-])(?:[a-z-]+:)*(?:text|bg|border)-(?:white|black)(?:\/\d+)?(?![\w-])/g
  ],
  ['hex colour', /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{8}\b|#fff\b|#000\b/g],
  // A solid status fill carrying text (a destructive button, a badge); a bar or a dot without text is fine
  [
    'solid status fill with text',
    /bg-\[var\(--(?:error|success|warning|info)-color\)\](?!\/)[^"'`]*\btext-|\btext-[^"'`]*bg-\[var\(--(?:error|success|warning|info)-color\)\](?!\/)/g
  ],
  // Status text on its own fill written with arbitrary values (fails AA in light for ok and warn)
  [
    'status text on its soft fill',
    /bg-\[var\(--(success|warning)-color\)\]\/\d+[^"'`]*text-\[var\(--\1-color\)\]|text-\[var\(--(success|warning)-color\)\][^"'`]*bg-\[var\(--\2-color\)\]\/\d+/g
  ],
  // rgb()/rgba() with a hue; greys (equal channels: shadows, dims) are fine
  ['rgb colour', /rgba?\(\s*(?!(\d+)\s*,\s*\1\s*,\s*\1\b)\d+\s*,\s*\d+\s*,\s*\d+/g],
  // Highlight.js themes are fixed palettes: .hljs-* is coloured from the hl tokens in main.css
  ['highlight.js theme import', /highlight\.js\/styles\//g],
  // Status text on a fill of its own colour, via an inline style next to the class
  [
    'status text on its soft fill (inline)',
    /text-\[var\(--(success|warning)-color\)\][^>]*color-mix\(in srgb, var\(--\1-color\)|color-mix\(in srgb, var\(--(success|warning)-color\)[^>]*text-\[var\(--\2-color\)\]/g
  ],
  // An accent tint under text uses the theme's own strength (--accent-soft-pct); stronger fails AA
  ['accent tint', /color-mix\(in srgb, var\(--accent-color\) \d+%/g],
  ['runtime theme class', /`theme-\$\{|'theme-'\s*\+|"theme-"\s*\+/g]
]
/** Status-coloured text on its own soft fill (ok, warn) or on a chip (ok, warn, log, dump) fails AA in light. */
const SOFT_CLASH =
  /class(?:Name)?=?["'`:][^"'`]*\btheme-(ok|warn)-soft(?![\w-])[^"'`]*\btheme-\1(?![\w-])|class(?:Name)?=?["'`:][^"'`]*\btheme-(ok|warn)(?![\w-])[^"'`]*\btheme-\2-soft(?![\w-])|class(?:Name)?=?["'`:][^"'`]*\btheme-bg-tertiary(?![\w-])[^"'`]*\btheme-(?:ok|warn|log|dump)(?![\w-])|class(?:Name)?=?["'`:][^"'`]*\btheme-(?:ok|warn|log|dump)(?![\w-])[^"'`]*\btheme-bg-tertiary(?![\w-])/g

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    const rel = relative(ROOT, p)
    if (statSync(p).isDirectory()) return SKIP_DIRS.includes(rel) ? [] : files(p)
    if (!/\.(vue|ts)$/.test(name) || /\.test\.ts$/.test(name) || SKIP_FILES.includes(rel)) return []
    return [rel]
  })
}

/** A text field's edge is the input edge (3:1); theme-border is for decorative lines (1.5:1). */
function fieldEdges(rel: string, text: string): string[] {
  const out: string[] = []
  const constants: Record<string, string> = {}
  for (const c of text.matchAll(/\bconst\s+(\w+)\s*=\s*\n?\s*['"`]([^'"`]*)['"`]/g))
    constants[c[1]] = c[2]
  // Quote-aware: a `>` inside an attribute value does not end the tag
  for (const m of text.matchAll(/<(input|select|textarea)\b(?:[^>"']|"[^"]*"|'[^']*')*>/g)) {
    const tag = m[0]
    if (/type="(checkbox|radio|range|hidden|file)"|sr-only/.test(tag)) continue
    const literal = [...tag.matchAll(/\bclass="([^"]*)"/g)].map((c) => c[1])
    // A bound class names constants (`:class="input"`, `:class="[input, 'font-mono']"`): read their strings
    const bound = [...tag.matchAll(/:class="([^"]*)"/g)].flatMap((c) =>
      [...c[1].matchAll(/\b([A-Za-z_]\w*)\b/g)].map((id) => constants[id[1]] ?? '')
    )
    const classes = [...literal, ...bound].join(' ')
    if (/\btheme-border\b/.test(classes) && !/\btheme-edge\b/.test(classes)) {
      const line = text.slice(0, m.index).split('\n').length
      out.push(`${rel}:${line} field edge: <${m[1]}> with theme-border, not theme-edge`)
    }
  }
  return out
}

/** CSS rules (style blocks): ok or warn text on a fill of its own colour fails AA in light. */
function cssClashes(rel: string, text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(/\{[^{}]*\}/g)) {
    const body = m[0]
    const own = body.match(/(?:^|[;\s{])color:\s*var\(--(success|warning)-color\)/)
    if (own && new RegExp(`color-mix\\([^)]*var\\(--${own[1]}-color\\)`).test(body)) {
      const line = text.slice(0, m.index).split('\n').length
      out.push(`${rel}:${line} status text on its soft fill (css): ${own[1]}`)
    }
  }
  return out
}

/** Variant-prefixed theme classes need a generator: an @utility, or a hand-written escaped rule. */
const MAIN_CSS = readFileSync(join(ROOT, 'assets/main.css'), 'utf8')
const UTILITIES = new Set([...MAIN_CSS.matchAll(/@utility\s+([\w-]+)/g)].map((m) => m[1]))
function generated(cls: string): boolean {
  const name = cls.slice(cls.lastIndexOf(':') + 1)
  if (UTILITIES.has(name)) return true
  return MAIN_CSS.includes('.' + cls.replace(/:/g, '\\:'))
}

function violations(): string[] {
  const out: string[] = []
  for (const rel of files(ROOT)) {
    const text = readFileSync(join(ROOT, rel), 'utf8')
    out.push(...fieldEdges(rel, text), ...cssClashes(rel, text))
    for (const m of text.matchAll(/(?<![\w-])((?:[a-z-]+:)+theme-[\w-]+)/g))
      if (!generated(m[1])) out.push(`${rel} variant with no rule: ${m[1]}`)
    const lines = text.split('\n')
    lines.forEach((line, i) => {
      for (const [name, re] of RULES) {
        for (const m of line.matchAll(re)) {
          if ((ALLOWED[rel] ?? []).includes(m[0])) continue
          out.push(`${rel}:${i + 1} ${name}: ${m[0]}`)
        }
      }
      for (const m of line.matchAll(SOFT_CLASH))
        out.push(`${rel}:${i + 1} status text on its soft fill: ${m[0]}`)
    })
  }
  return out
}

describe('palette guard', () => {
  it('no component colour bypasses the theme', () => {
    expect(violations()).toEqual([])
  })
})

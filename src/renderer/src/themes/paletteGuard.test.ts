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
  'components/UI/BaseModal.vue': ['bg-black']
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
  for (const m of text.matchAll(/<(input|select|textarea)\b[^>]*>/g)) {
    const tag = m[0]
    if (/type="(checkbox|radio|range|hidden|file)"|sr-only/.test(tag)) continue
    const classes = [...tag.matchAll(/class="([^"]*)"/g)].map((c) => c[1]).join(' ')
    if (/\btheme-border\b/.test(classes) && !/\btheme-edge\b/.test(classes)) {
      const line = text.slice(0, m.index).split('\n').length
      out.push(`${rel}:${line} field edge: <${m[1]}> with theme-border, not theme-edge`)
    }
  }
  return out
}

function violations(): string[] {
  const out: string[] = []
  for (const rel of files(ROOT)) {
    const text = readFileSync(join(ROOT, rel), 'utf8')
    out.push(...fieldEdges(rel, text))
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

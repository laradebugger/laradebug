import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(process.cwd(), 'src/renderer/src/components')
// Folders not yet moved to the roles; each migration task removes its own
const PENDING = new Set([
  'Assistant',
  'Database',
  'Mosaic',
  'Editor',
  'Detail',
  'Layout',
  'Sidebar',
  'Tabs',
  'UI',
  'Settings',
  'Onboarding'
])
const ROLE = /(?<![\w-])btn-(?:primary|secondary|icon|quiet|toggle|row|danger|link)(?![\w-])/g
const STATE = /(?<![\w-])(?:hover|active|focus|focus-visible|focus-within|disabled):/
const OUTLINE_OFF = /(?<![\w-])outline-(?:none|0)(?![\w-])/

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? vueFiles(p) : n.endsWith('.vue') ? [p] : []
  })
}

export function buttonProblems(file: string, source: string): string[] {
  const out: string[] = []
  for (const m of source.matchAll(/<button\b([\s\S]*?)>/g)) {
    const attrs = m[1]
    const line = source.slice(0, m.index).split('\n').length
    const at = `${file}:${line}`
    if (/\bdata-btn-exempt="[^"]+"/.test(attrs)) continue
    const stat = [...attrs.matchAll(/(?<![:\w-])class="([^"]*)"/g)].map((x) => x[1]).join(' ')
    const bound = [...attrs.matchAll(/:class="([^"]*)"/g)].map((x) => x[1]).join(' ')
    const roles = stat.match(ROLE) ?? []
    if (roles.length !== 1) out.push(`${at} has ${roles.length} role classes`)
    if (ROLE.test(bound)) out.push(`${at} sets a role in :class`)
    ROLE.lastIndex = 0
    if (STATE.test(stat) || STATE.test(bound)) out.push(`${at} has its own state class`)
    if (OUTLINE_OFF.test(stat) || OUTLINE_OFF.test(bound)) out.push(`${at} turns its outline off`)
    if (
      roles[0] === 'btn-toggle' &&
      !/(?::aria-pressed|aria-pressed=|\bdata-on\b|:data-on)/.test(attrs)
    )
      out.push(`${at} is a toggle without aria-pressed or data-on`)
  }
  return out
}

describe('buttons (spec 2026-10-09)', () => {
  it('the checker catches each problem', () => {
    const p = (s: string) => buttonProblems('x.vue', s)
    expect(p('<button class="btn-quiet h-6">a</button>')).toEqual([])
    expect(p('<button class="h-6">a</button>')).toEqual(['x.vue:1 has 0 role classes'])
    expect(p('<button class="btn-quiet btn-icon">a</button>')).toEqual([
      'x.vue:1 has 2 role classes'
    ])
    expect(p('<button class="btn-quiet hover:underline">a</button>')).toEqual([
      'x.vue:1 has its own state class'
    ])
    expect(p('<button class="btn-quiet group-hover:opacity-100">a</button>')).toEqual([])
    expect(p('<button class="btn-row outline-none">a</button>')).toEqual([
      'x.vue:1 turns its outline off'
    ])
    expect(p('<button class="btn-toggle">a</button>')).toEqual([
      'x.vue:1 is a toggle without aria-pressed or data-on'
    ])
    expect(p('<button class="btn-toggle" :aria-pressed="on">a</button>')).toEqual([])
    expect(
      p('<button class="h-6" :class="x ? \'btn-primary\' : \'btn-quiet\'">a</button>')
    ).toContain('x.vue:1 sets a role in :class')
    expect(p('<button class="h-6" data-btn-exempt="drawn by the tab">a</button>')).toEqual([])
  })

  it('every migrated button has one role and no state classes of its own', () => {
    const problems = vueFiles(ROOT)
      .filter((f) => !PENDING.has(relative(ROOT, f).split('/')[0]))
      .flatMap((f) => buttonProblems(relative(ROOT, f), readFileSync(f, 'utf8')))
    expect(problems).toEqual([])
  })
})

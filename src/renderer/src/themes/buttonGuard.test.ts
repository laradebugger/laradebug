import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

const ROOT = resolve(process.cwd(), 'src/renderer/src/components')
const ROLE = /(?<![\w-])btn-(?:primary|secondary|icon|quiet|toggle|row|danger|link)(?![\w-])/g
// a button hidden until hover still shows on keyboard focus: focus(-visible):opacity-* is a reveal
const STATE =
  /(?<![\w-])(?:(?:hover|active|focus-within|disabled):|(?:focus|focus-visible):(?!opacity-))/
const OUTLINE_OFF = /(?<![\w-])outline-(?:none|0)(?![\w-])/

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n)
    return statSync(p).isDirectory() ? vueFiles(p) : n.endsWith('.vue') ? [p] : []
  })
}

/** The SFC's top-level template: a <button> in a script comment is not a button */
function templateOf(source: string): { text: string; offset: number } {
  const start = /^<template[^>]*>/m.exec(source)
  if (!start) return { text: source, offset: 0 }
  const ends = [...source.matchAll(/^<\/template>/gm)]
  const end = ends.length ? ends[ends.length - 1].index! : source.length
  // an HTML comment that names a <button> is not one; keep its newlines so lines still count
  const text = source
    .slice(start.index, end)
    .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, ' '))
  return { text, offset: start.index }
}

export function buttonProblems(file: string, whole: string): string[] {
  const out: string[] = []
  const { text: source, offset } = templateOf(whole)
  for (const m of source.matchAll(/<button\b((?:[^>"']|"[^"]*"|'[^']*')*)>/g)) {
    const attrs = m[1]
    const line = whole.slice(0, offset + m.index!).split('\n').length
    const at = `${file}:${line}`
    if (/\bdata-btn-exempt="[^"]+"/.test(attrs)) continue
    const stat = [...attrs.matchAll(/(?<![:\w-])class="([^"]*)"/g)].map((x) => x[1]).join(' ')
    const bound = [...attrs.matchAll(/:class="([^"]*)"/g)].map((x) => x[1]).join(' ')
    const roles = stat.match(ROLE) ?? []
    if (roles.length !== 1) out.push(`${at} has ${roles.length} role classes`)
    // the old .btn class is gone; a leftover draws nothing
    if (/(?<![\w-])btn(?![\w-])/.test(stat)) out.push(`${at} has the old btn class`)
    if (ROLE.test(bound)) out.push(`${at} sets a role in :class`)
    ROLE.lastIndex = 0
    // in :class only the class names count, not object keys like { active: on }
    const boundNames = [...bound.matchAll(/'([^']*)'|`([^`]*)`/g)]
      .map((x) => x[1] ?? x[2])
      .join(' ')
    if (STATE.test(stat) || STATE.test(boundNames)) out.push(`${at} has its own state class`)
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
    expect(
      p(
        '<script>\n// a <button> in a comment\n</script>\n<template>\n<button class="btn-quiet">a</button>\n</template>'
      )
    ).toEqual([])
    expect(p('<button class="h-6">a</button>')).toEqual(['x.vue:1 has 0 role classes'])
    expect(p('<button class="btn-quiet btn-icon">a</button>')).toEqual([
      'x.vue:1 has 2 role classes'
    ])
    expect(p('<button class="btn-quiet hover:underline">a</button>')).toEqual([
      'x.vue:1 has its own state class'
    ])
    expect(p('<button class="btn-quiet" :class="{ active: on }">a</button>')).toEqual([])
    expect(p(`<button class="btn-quiet" :class="on ? 'hover:underline' : ''">a</button>`)).toEqual([
      'x.vue:1 has its own state class'
    ])
    expect(p('<button class="btn-quiet group-hover:opacity-100">a</button>')).toEqual([])
    expect(p('<button class="btn-icon opacity-0 focus-visible:opacity-100">a</button>')).toEqual([])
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
    expect(
      p(
        '<template>\n<!-- a <button> in a comment -->\n<button class="btn-quiet">a</button>\n</template>'
      )
    ).toEqual([])
    expect(p('<button class="btn-quiet hover:opacity-75">a</button>')).toEqual([
      'x.vue:1 has its own state class'
    ])
    expect(p('<button class="btn btn-secondary">a</button>')).toEqual([
      'x.vue:1 has the old btn class'
    ])
    // an arrow function in an attribute is not the end of the tag
    expect(p('<button @click="() => go()" class="btn-quiet h-6">a</button>')).toEqual([])
  })

  it('every migrated button has one role and no state classes of its own', () => {
    const problems = vueFiles(ROOT).flatMap((f) =>
      buttonProblems(relative(ROOT, f), readFileSync(f, 'utf8'))
    )
    expect(problems).toEqual([])
  })
})

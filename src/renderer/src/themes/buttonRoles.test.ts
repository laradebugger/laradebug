import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const css = readFileSync(resolve(process.cwd(), 'src/renderer/src/assets/main.css'), 'utf8')
const ROLES = ['primary', 'secondary', 'icon', 'quiet', 'toggle', 'row', 'danger', 'link']
const block = (name: string) => {
  const start = css.indexOf(`@utility ${name} {`)
  if (start < 0) return ''
  let depth = 0
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(start, i + 1)
  }
  return ''
}

describe('button roles (spec 2026-10-09)', () => {
  it.each(ROLES)('btn-%s has every state, and none fires on a disabled button', (role) => {
    const b = block(`btn-${role}`)
    expect(b, `@utility btn-${role}`).not.toBe('')
    expect(b).toMatch(/&:hover:not\(:disabled\)/)
    expect(b).toMatch(/&:active:not\(:disabled\)/)
    // rows ring inside (their own test); every other role rings 2 px out with the halo
    if (role !== 'row')
      expect(b).toMatch(
        /&:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--accent-color\)[^}]*outline-offset:\s*2px[^}]*var\(--focus-halo\)/
      )
    expect(b).toMatch(/&:disabled\s*\{[^}]*opacity:\s*0?\.4/)
    expect(b).not.toMatch(/transform|scale|translate/)
    expect(b).not.toMatch(/(?:^|[;{\s])(?:width|height|padding|margin|border-radius):/)
  })

  it('the primary uses the accent steps', () => {
    const b = block('btn-primary')
    expect(b).toMatch(/var\(--accent-hover\)/)
    expect(b).toMatch(/var\(--accent-pressed\)/)
  })

  it('quiet fills step to bg-active on something already tinted', () => {
    for (const role of ['icon', 'quiet'])
      expect(block(`btn-${role}`)).toMatch(
        /theme-bg-tertiary[^{]*&:hover:not\(:disabled\)|:where\(\.theme-bg-tertiary\) &:hover:not\(:disabled\)/
      )
    expect(block('btn-toggle')).toMatch(
      /\[aria-pressed=['"]true['"]\][^{]*\{[^}]*var\(--bg-tertiary\)/
    )
    expect(block('btn-toggle')).toMatch(
      /\[aria-pressed=['"]true['"]\]:hover:not\(:disabled\)[^{]*\{[^}]*var\(--bg-active\)/
    )
    expect(block('btn-row')).toMatch(
      /\[aria-selected=['"]true['"]\]:hover:not\(:disabled\)[^{]*\{[^}]*var\(--bg-active\)/
    )
  })

  it('a selected quiet button (an underline tab) has primary text', () => {
    expect(block('btn-quiet')).toMatch(
      /&\[aria-selected=['"]true['"]\][^{]*\{[^}]*color:\s*var\(--text-primary\)/
    )
    // the current step of a wizard (aria-current) reads the same
    expect(block('btn-quiet')).toMatch(
      /&\[aria-current\][^{]*\{[^}]*color:\s*var\(--text-primary\)/
    )
  })

  it('a chip (a quiet button with theme-bg-tertiary) keeps its fill and hovers one step up', () => {
    for (const role of ['secondary', 'icon', 'quiet', 'toggle', 'row', 'danger', 'link']) {
      // the base button reset is transparent; a role's own rest fill would fight a chip's class
      expect(block(`btn-${role}`), role).not.toMatch(/\{\s*background-color:\s*transparent/)
    }
    for (const role of ['icon', 'quiet'])
      expect(block(`btn-${role}`)).toMatch(
        /&\.theme-bg-tertiary:hover:not\(:disabled\)[^{]*\{[^}]*var\(--bg-active\)/
      )
  })

  it('a radio row or toggle (aria-checked) shows its on state like aria-selected / aria-pressed', () => {
    expect(block('btn-row')).toMatch(
      /\[aria-checked=['"]true['"]\][^{]*\{[^}]*var\(--bg-tertiary\)/
    )
    expect(block('btn-toggle')).toMatch(
      /\[aria-checked=['"]true['"]\][^{]*\{[^}]*var\(--bg-tertiary\)/
    )
  })

  it('a destructive menu row (data-danger) reads in the error colour and hovers to its soft fill', () => {
    const b = block('btn-row')
    expect(b).toMatch(/&\[data-danger\]\s*\{[^}]*color:\s*var\(--error-color\)/)
    expect(b).toMatch(/&\[data-danger\]:hover:not\(:disabled\)[^{]*\{[^}]*--error-color\) 12%/)
  })

  it('a focus-ring utility for rows that are not buttons', () => {
    expect(block('focus-ring')).toMatch(/&:focus-visible/)
  })

  it('the old button classes are gone', () => {
    // the old @layer components rules (the roles are @utility blocks now)
    expect(css).not.toMatch(/\.btn-(?:primary|secondary|ghost)(?::hover:not\(:disabled\))?\s*\{/)
    expect(css).not.toMatch(/\.btn\s*\{/)
  })

  it('inside a flush strip (data-ring-inset) the focus ring sits inside, so the strip edge does not cut it', () => {
    // unlayered, so it wins over the role utilities without !important
    const unlayered = css.replace(/@layer[\s\S]*?\n\}\n/g, '')
    expect(unlayered).toMatch(
      /\[data-ring-inset\][^{]*:focus-visible[^{]*\{[^}]*outline-offset:\s*-2px[^}]*box-shadow:\s*none/
    )
    // an inset ring on an accent fill would vanish: it takes the accent's text colour
    expect(unlayered).toMatch(
      /\[data-ring-inset\] \.btn-primary:focus-visible\s*\{[^}]*outline-color:\s*var\(--accent-text\)/
    )
  })

  it('a secondary with data-tone="warn" (Run on a remote) has the warning edge and soft fill; hover underlines', () => {
    const b = block('btn-secondary')
    expect(b).toMatch(
      /&\[data-tone=['"]warn['"]\][^{]*\{[^}]*--warning-color\) 45%[^}]*--warning-color\) 12%/
    )
    expect(b).toMatch(
      /&\[data-tone=['"]warn['"]\]:hover:not\(:disabled\)[^{]*\{[^}]*text-decoration:\s*underline/
    )
  })

  it('a row rings inside (rows fill their list edge to edge), and reads any aria-current as current', () => {
    const b = block('btn-row')
    expect(b).toMatch(/&:focus-visible\s*\{[^}]*outline-offset:\s*-2px[^}]*box-shadow:\s*none/)
    expect(b).toMatch(
      /\[aria-current\]:not\(\[aria-current=['"]false['"]\]\)[^{]*\{[^}]*var\(--bg-tertiary\)/
    )
  })

  it('a link has an accent tone (a value you can follow) and an inherit tone (on a coloured bar)', () => {
    const b = block('btn-link')
    expect(b).toMatch(/&\[data-tone=['"]accent['"]\]\s*\{[^}]*color:\s*var\(--accent-color\)/)
    expect(b).toMatch(/&\[data-tone=['"]inherit['"]\]\s*\{[^}]*color:\s*inherit/)
  })
})

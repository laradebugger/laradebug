import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// The shortcut list is written by hand; every accelerator of the app menu must be in it
const MENU = readFileSync(resolve(process.cwd(), 'src/main/menu.ts'), 'utf8')
const INFO = readFileSync(
  resolve(process.cwd(), 'src/renderer/src/components/UI/InfoModal.vue'),
  'utf8'
)

const NAMES: Record<string, string> = {
  cmdorctrl: 'cmd',
  '⌘': 'cmd',
  shift: 'shift',
  '⇧': 'shift',
  ctrl: 'ctrl',
  '⌃': 'ctrl',
  alt: 'alt',
  '⌥': 'alt'
}
const norm = (keys: string[]) =>
  keys
    .map((k) => NAMES[k.toLowerCase()] ?? k.toLowerCase())
    .sort()
    .join('+')

describe('InfoModal shortcuts', () => {
  it('lists every accelerator of the app menu', () => {
    const listed = new Set(
      [...INFO.matchAll(/keys: \[([^\]]*)\]/g)].map((m) =>
        norm([...m[1].matchAll(/'([^']+)'/g)].map((k) => k[1]))
      )
    )
    const menu = [...MENU.matchAll(/accelerator: '([^']+)'/g)].map((m) => m[1])
    expect(menu.length).toBeGreaterThan(15)
    const missing = menu.filter((a) => !listed.has(norm(a.split('+'))))
    expect(missing).toEqual([])
  })
})

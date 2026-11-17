import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import { join, resolve } from 'path'
import { secureWebPreferences } from '../windowSecurity'

const root = resolve(__dirname, '../../../..')
const read = (path: string): string => readFileSync(join(root, path), 'utf8')

describe('secureWebPreferences', () => {
  it('sandboxes the renderer and keeps Node out of it', () => {
    const prefs = secureWebPreferences('/app/preload.js')
    expect(prefs).toMatchObject({
      preload: '/app/preload.js',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false
    })
  })
})

describe('every window', () => {
  it('is created with secureWebPreferences', () => {
    const source = read('src/main/index.ts')
    const windows = source.match(/new BrowserWindow\(/g) ?? []
    const secured = source.match(/webPreferences: secureWebPreferences\(/g) ?? []
    expect(windows.length).toBeGreaterThan(0)
    expect(secured.length).toBe(windows.length)
    expect(source).not.toMatch(/sandbox:\s*false/)
    expect(source).not.toMatch(/nodeIntegration:\s*true/)
  })
})

describe('the sandboxed preload', () => {
  const files = readdirSync(join(root, 'src/preload')).filter(
    (f) => /\.ts$/.test(f) && !f.endsWith('.d.ts')
  )
  const sources = files.map((f) => ({ f, text: read(`src/preload/${f}`) }))

  it('imports nothing at run time but electron', () => {
    for (const { f, text } of sources) {
      const runtime = [...text.matchAll(/^import\s+(?!type\b)[^'"]*from\s+['"]([^'"]+)['"]/gm)].map(
        (m) => m[1]
      )
      expect(runtime, f).toEqual(runtime.filter((m) => m === 'electron'))
      expect(text, f).not.toMatch(/\brequire\(/)
    }
  })

  it('uses none of the globals Electron 45 removed from sandboxed preloads', () => {
    for (const { f, text } of sources) {
      expect(text, f).not.toMatch(/\b(Buffer|setImmediate|clearImmediate)\b/)
      expect(text, f).not.toMatch(/from ['"](events|timers|url|node:[a-z]+)['"]/)
    }
  })
})

describe('the macOS entitlements', () => {
  it('grant only JIT, so nothing can inject a library into the signed app', () => {
    const plist = read('resources/entitlements.mac.plist')
    const keys = [...plist.matchAll(/<key>([^<]+)<\/key>/g)].map((m) => m[1])
    expect(keys).toEqual(['com.apple.security.cs.allow-jit'])
  })
})

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

/**
 * Every IPC handler that takes a path checks it in main before using it: files and folders with
 * validatePathWithinProject, anything that runs PHP, git or a watcher in a project with
 * requireProjectRoot. A new handler that forgets fails here.
 */
const SOURCE = readFileSync(resolve(__dirname, '../../index.ts'), 'utf8')
const PATH_PARAM = /^(projectPath|filePath|dirPath|baseDir|folderPath|oldPath|newPath)$/
const EXEMPT: Record<string, string> = {
  // The add-project check: it looks at a folder that is not a project yet
  'project:validate': 'checks a folder before it is added',
  // Only a location for the save dialog to start in
  'dialog:saveFile': 'a default location, never read or written by main'
}

function handlers(): Array<{ channel: string; params: string[]; body: string }> {
  const starts = [...SOURCE.matchAll(/ipcMain\.handle\(\s*'([^']+)',\s*(?:async\s*)?\(([^)]*)\)/g)]
  return starts.map((m, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : SOURCE.length
    const params = m[2]
      .split(',')
      .map((p) => p.trim().split(/[?:=\s]/)[0])
      .filter(Boolean)
    return { channel: m[1], params, body: SOURCE.slice(m.index, end) }
  })
}

describe('IPC path checks', () => {
  it('finds the handlers it guards', () => {
    expect(
      handlers().filter((h) => h.params.some((p) => PATH_PARAM.test(p))).length
    ).toBeGreaterThan(40)
  })
  it('checks every path parameter in main', () => {
    const missing: string[] = []
    for (const h of handlers()) {
      if (EXEMPT[h.channel]) continue
      for (const p of h.params.filter((x) => PATH_PARAM.test(x))) {
        const checked = new RegExp(`(validatePathWithinProject|requireProjectRoot)\\(${p}\\b`)
        if (!checked.test(h.body)) missing.push(`${h.channel}: ${p}`)
      }
    }
    expect(missing).toEqual([])
  })
})

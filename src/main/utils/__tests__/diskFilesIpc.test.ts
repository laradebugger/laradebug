import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'

// Files for the assistant come from anywhere on disk, so no path from the page may reach the
// reader: picking reads in main; a drop resolves its File objects to paths inside the preload
// (webUtils.getPathForFile gives '' for a File made in JS)
const preload = readFileSync(resolve(process.cwd(), 'src/preload/index.ts'), 'utf8')
const main = readFileSync(resolve(process.cwd(), 'src/main/index.ts'), 'utf8')

describe('disk files over IPC', () => {
  it('the preload never forwards paths from the page to the reader', () => {
    expect(preload).not.toMatch(/readDiskFiles:\s*\(paths/)
    expect(preload).not.toMatch(/invoke\('ai:readDiskFiles'/)
    expect(preload).not.toMatch(/invoke\('dialog:pickAttachments'/)
  })

  it('a drop resolves real File objects in the preload; a pick reads in main', () => {
    const at = preload.lastIndexOf('readDroppedFiles: (files') // the implementation, after the interface
    const dropped = preload.slice(at, at + 300)
    expect(dropped).toMatch(/invoke\(\s*'ai:readDroppedFiles'/)
    expect(dropped).toMatch(/webUtils\.getPathForFile/)
    expect(preload).toMatch(
      /pickAndReadAttachments:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('ai:pickAndReadAttachments'\)/
    )
    expect(main).toMatch(
      /ipcMain\.handle\('ai:pickAndReadAttachments'[\s\S]{0,400}showOpenDialog[\s\S]{0,400}readDiskFiles/
    )
  })

  it('both are rate limited', () => {
    expect(main).toMatch(
      /ipcMain\.handle\('ai:pickAndReadAttachments'[\s\S]{0,200}checkRateLimit\('ai:pickAndReadAttachments'\)/
    )
    expect(main).toMatch(
      /ipcMain\.handle\('ai:readDroppedFiles'[\s\S]{0,200}checkRateLimit\('ai:readDroppedFiles'\)/
    )
  })
})

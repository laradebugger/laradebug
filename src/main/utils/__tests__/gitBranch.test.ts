import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { gitBranch } from '../gitBranch'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ld-git-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('gitBranch', () => {
  it('reads the branch from .git/HEAD', async () => {
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'HEAD'), 'ref: refs/heads/feature/shell\n')
    expect(await gitBranch(dir)).toBe('feature/shell')
  })
  it('shows a detached head as its short sha', async () => {
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'HEAD'), 'e0305dd1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7\n')
    expect(await gitBranch(dir)).toBe('e0305dd')
  })
  it('follows a worktree .git file one hop', async () => {
    const real = join(dir, 'real')
    mkdirSync(real, { recursive: true })
    writeFileSync(join(real, 'HEAD'), 'ref: refs/heads/wt\n')
    const project = join(dir, 'project')
    mkdirSync(project)
    writeFileSync(join(project, '.git'), `gitdir: ${real}\n`)
    expect(await gitBranch(project)).toBe('wt')
  })
  it('is null without a repository or with an unreadable HEAD', async () => {
    expect(await gitBranch(dir)).toBeNull()
    mkdirSync(join(dir, '.git'))
    writeFileSync(join(dir, '.git', 'HEAD'), '')
    expect(await gitBranch(dir)).toBeNull()
  })
})

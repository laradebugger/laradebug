import { describe, it, expect, vi } from 'vitest'
import { mkdtempSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { execFileSync } from 'child_process'
import * as cp from 'child_process'
import { readBranch } from '../gitBranch'

vi.mock('child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('child_process')>()
  return { ...actual, execFile: vi.fn(actual.execFile) }
})

describe('readBranch', () => {
  it('returns the current branch of a repo', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ld-git-'))
    execFileSync('git', ['init', '-q', '-b', 'feature/x'], { cwd: dir })
    execFileSync(
      'git',
      ['-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-q', '--allow-empty', '-m', 'i'],
      { cwd: dir }
    )
    expect(await readBranch(dir)).toBe('feature/x')
  })

  it('returns null outside a repo or for a missing folder', async () => {
    expect(await readBranch(mkdtempSync(join(tmpdir(), 'ld-nogit-')))).toBeNull()
    expect(await readBranch('/no/such/folder')).toBeNull()
  })

  it('readBranch runs git without a shell', async () => {
    const spy = vi.mocked(cp.execFile)
    spy.mockClear()
    await readBranch('/tmp/$(touch pwned)')
    const call = spy.mock.calls[0] as unknown[]
    expect(call[0]).toBe('git')
    const opts = call[2] as { shell?: boolean; cwd?: string }
    expect(opts.shell).toBeFalsy()
    expect(opts.cwd).toBe('/tmp/$(touch pwned)')
  })
})

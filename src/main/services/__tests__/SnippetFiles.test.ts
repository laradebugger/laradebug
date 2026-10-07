import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  existsSync,
  readFileSync,
  symlinkSync,
  rmSync,
  realpathSync
} from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { SnippetFiles } from '../SnippetFiles'
import type { SnippetRef } from '../../../shared/types'

let userData: string
let project: string
let outside: string
let trash: ReturnType<typeof vi.fn>
let svc: SnippetFiles

const P = (folder: string | null, slug: string): SnippetRef => ({
  scope: 'project',
  projectId: 'p1',
  folder,
  slug
})
const G = (folder: string | null, slug: string): SnippetRef => ({ scope: 'global', folder, slug })
const projectRoot = () => join(project, '.laradebug', 'snippets')
const globalRoot = () => join(userData, 'snippets')

beforeEach(() => {
  userData = mkdtempSync(join(tmpdir(), 'ld-ud-'))
  project = mkdtempSync(join(tmpdir(), 'ld-proj-'))
  outside = mkdtempSync(join(tmpdir(), 'ld-out-'))
  trash = vi.fn(async (p: string) => rmSync(p, { recursive: true, force: true }))
  svc = new SnippetFiles({
    userData,
    projectPath: (id) => (id === 'p1' ? project : null),
    trash: trash as unknown as (path: string) => Promise<void>
  })
})

describe('SnippetFiles: listing and files', () => {
  it('lists one level: folders with their snippets, root snippets, other files ignored', async () => {
    mkdirSync(join(projectRoot(), 'deployments'), { recursive: true })
    mkdirSync(join(projectRoot(), 'a', 'b'), { recursive: true })
    writeFileSync(
      join(projectRoot(), 'deployments', 'failed-deployments.php'),
      "<?php\n$x = D::where('s', ${1:'f'})->sub${2:Week}();"
    )
    writeFileSync(join(projectRoot(), 'server-health.php'), 'Server::all();')
    writeFileSync(join(projectRoot(), 'notes.txt'), 'x')
    writeFileSync(join(projectRoot(), 'Bad Name.php'), 'x')
    writeFileSync(join(projectRoot(), 'a', 'b', 'deep.php'), 'x')
    const l = await svc.list('project', 'p1')
    expect(l.folders.map((f) => f.slug).sort()).toEqual(['a', 'deployments'])
    expect(l.folders.find((f) => f.slug === 'deployments')?.name).toBe('Deployments')
    const byslug = Object.fromEntries(l.snippets.map((s) => [s.slug, s]))
    expect(Object.keys(byslug).sort()).toEqual(['failed-deployments', 'server-health'])
    expect(byslug['failed-deployments']).toMatchObject({
      folder: 'deployments',
      name: 'Failed deployments',
      fields: 2,
      firstLine: "$x = D::where('s', ${1:'f'})->sub${2:Week}();",
      scope: 'project',
      projectId: 'p1'
    })
    expect(byslug['server-health'].folder).toBeNull()
  })

  it('a missing root lists nothing', async () => {
    expect(await svc.list('global')).toEqual({ folders: [], snippets: [] })
  })

  it('write creates the folder and refuses to overwrite on create', async () => {
    await svc.write(P('queue', 'x'), 'a', { create: true })
    expect(readFileSync(join(projectRoot(), 'queue', 'x.php'), 'utf8')).toBe('a')
    await expect(svc.write(P('queue', 'x'), 'b', { create: true })).rejects.toThrow(/^exists:/)
    await svc.write(P('queue', 'x'), 'c')
    expect(await svc.read(P('queue', 'x'))).toBe('c')
  })

  it('rename, move and copy, refusing a clash', async () => {
    await svc.write(G(null, 'a'), '1', { create: true })
    await svc.write(G(null, 'b'), '2', { create: true })
    await expect(svc.rename(G(null, 'a'), 'b')).rejects.toThrow(/^exists:/)
    const renamed = await svc.rename(G(null, 'a'), 'c')
    expect(renamed).toEqual(G(null, 'c'))
    await svc.createFolder('global', 'f')
    const moved = await svc.move(G(null, 'c'), 'f')
    expect(existsSync(join(globalRoot(), 'f', 'c.php'))).toBe(true)
    expect(existsSync(join(globalRoot(), 'c.php'))).toBe(false)
    const copied = await svc.copy(moved, 'project', 'p1')
    expect(copied).toEqual(P('f', 'c'))
    expect(readFileSync(join(projectRoot(), 'f', 'c.php'), 'utf8')).toBe('1')
    await expect(svc.copy(moved, 'project', 'p1')).rejects.toThrow(/^exists:/)
    // into another folder: the target folder, not the source's folder name
    const into = await svc.copy(moved, 'project', 'p1', null)
    expect(into).toMatchObject({ scope: 'project', folder: null, slug: moved.slug })
    await svc.write(G('f', 'b'), 'x', { create: true })
    await expect(svc.move(G(null, 'b'), 'f')).rejects.toThrow(/^exists:/)
  })

  it('renames a folder, refusing a clash', async () => {
    await svc.createFolder('global', 'one')
    await svc.createFolder('global', 'two')
    await expect(svc.renameFolder('global', 'one', 'two')).rejects.toThrow(/^exists:/)
    await svc.renameFolder('global', 'one', 'three')
    expect(existsSync(join(globalRoot(), 'three'))).toBe(true)
  })

  it('trash goes through the trash function, for a snippet and a folder', async () => {
    await svc.write(G('f', 'x'), 'a', { create: true })
    await svc.trash(G('f', 'x'))
    expect(trash).toHaveBeenCalledWith(join(realpathSync(globalRoot()), 'f', 'x.php'))
    await svc.trash({ scope: 'global', folder: 'f' })
    expect(trash).toHaveBeenLastCalledWith(join(realpathSync(globalRoot()), 'f'))
  })

  it('refuses refs that escape the root', async () => {
    for (const bad of [
      { folder: '..', slug: 'x' },
      { folder: null, slug: '../x' },
      { folder: 'a/b', slug: 'x' },
      { folder: null, slug: '/etc/passwd' },
      { folder: null, slug: '' }
    ]) {
      await expect(svc.read({ scope: 'global', ...bad } as SnippetRef)).rejects.toThrow(
        /^(invalid|escape):/
      )
    }
    mkdirSync(globalRoot(), { recursive: true })
    writeFileSync(join(outside, 'x.php'), 'secret')
    symlinkSync(outside, join(globalRoot(), 'evil'))
    await expect(svc.read(G('evil', 'x'))).rejects.toThrow(/^escape:/)
    await expect(svc.write(G('evil', 'y'), 'z')).rejects.toThrow(/^escape:/)
    expect(existsSync(join(outside, 'y.php'))).toBe(false)
    expect((await svc.list('global')).folders.map((f) => f.slug)).not.toContain('evil')
  })

  it('a snippet file that is a symlink out of the root is refused', async () => {
    mkdirSync(globalRoot(), { recursive: true })
    writeFileSync(join(outside, 'x.php'), 'secret')
    symlinkSync(join(outside, 'x.php'), join(globalRoot(), 'link.php'))
    await expect(svc.read(G(null, 'link'))).rejects.toThrow(/^escape:/)
  })

  it('an unknown project id is refused', async () => {
    await expect(svc.list('project', 'nope')).rejects.toThrow(/^invalid:/)
  })
})

describe('SnippetFiles: the one-time conversion', () => {
  const json = () => join(userData, 'snippets.json')
  const legacy = {
    snippets: [
      { id: 1, title: 'Fresh user', code: 'a', folderId: 'f1', createdAt: '' },
      { id: 2, title: 'Fresh user', code: 'b', folderId: 'f1', createdAt: '' },
      { id: 3, title: 'Benchmark', code: 'c', folderId: null, createdAt: '' },
      { id: 4, title: '***', code: 'd', folderId: 'gone', createdAt: '' }
    ],
    folders: [{ id: 'f1', name: 'Users', createdAt: '' }],
    nextSnippetId: 5
  }

  it('converts once: folders, clash suffixes, .bak', async () => {
    writeFileSync(json(), JSON.stringify(legacy))
    expect(await svc.convertLegacy(json())).toEqual({ converted: 4 })
    expect(readFileSync(join(globalRoot(), 'users', 'fresh-user.php'), 'utf8')).toBe('a')
    expect(readFileSync(join(globalRoot(), 'users', 'fresh-user-2.php'), 'utf8')).toBe('b')
    expect(readFileSync(join(globalRoot(), 'benchmark.php'), 'utf8')).toBe('c')
    expect(readFileSync(join(globalRoot(), 'snippet.php'), 'utf8')).toBe('d')
    expect(existsSync(json())).toBe(false)
    expect(existsSync(json() + '.bak')).toBe(true)
    expect(await svc.convertLegacy(json())).toBeNull()
    expect((await svc.list('global')).snippets).toHaveLength(4)
  })

  it('a retry after a half-done run does not duplicate what was written', async () => {
    writeFileSync(json(), JSON.stringify(legacy))
    mkdirSync(join(globalRoot(), 'users'), { recursive: true })
    writeFileSync(join(globalRoot(), 'users', 'fresh-user.php'), 'a')
    await svc.convertLegacy(json())
    expect(existsSync(join(globalRoot(), 'users', 'fresh-user-3.php'))).toBe(false)
    expect((await svc.list('global')).snippets).toHaveLength(4)
  })

  it('a failed conversion keeps the JSON', async () => {
    writeFileSync(json(), JSON.stringify(legacy))
    writeFileSync(globalRoot(), 'a file where the folder should be')
    await expect(svc.convertLegacy(json())).rejects.toThrow()
    expect(existsSync(json())).toBe(true)
  })

  it('nothing to convert gives null', async () => {
    expect(await svc.convertLegacy(json())).toBeNull()
    writeFileSync(json(), JSON.stringify({ snippets: [], folders: [] }))
    expect(await svc.convertLegacy(json())).toBeNull()
  })
})

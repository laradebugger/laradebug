import * as fs from 'fs/promises'
import { constants as FS } from 'fs'
import { join, dirname } from 'path'
import { isSlug, slugify, nameFromSlug, firstLine, fieldCount } from '../../shared/snippets'
import type {
  SnippetRef,
  SnippetScope,
  SnippetListing,
  SnippetEntry,
  SnippetFolderEntry
} from '../../shared/types'

interface Deps {
  userData: string
  projectPath: (projectId: string) => string | null
  trash: (path: string) => Promise<void>
}

/** A folder to trash: the scope and the folder's slug */
export interface SnippetFolderRef {
  scope: SnippetScope
  projectId?: string
  folder: string
}

const MAX_READ = 256 * 1024

const fail = (kind: 'invalid' | 'escape' | 'exists' | 'unwritable', detail: string): Error =>
  new Error(`${kind}: ${detail}`)

async function exists(path: string): Promise<boolean> {
  try {
    await fs.lstat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Snippet files, the only code that touches them: <project>/.laradebug/snippets for a project,
 * <userData>/snippets for everywhere. Addressed by ref, never by a path from the renderer; every
 * path is resolved here and checked to stay inside its root (no "..", no symlinks out).
 */
export class SnippetFiles {
  constructor(private deps: Deps) {}

  private rootPath(scope: SnippetScope, projectId?: string): string {
    if (scope === 'global') return join(this.deps.userData, 'snippets')
    if (scope !== 'project') throw fail('invalid', 'unknown scope')
    const path = projectId ? this.deps.projectPath(projectId) : null
    if (!path) throw fail('invalid', 'unknown project')
    return join(path, '.laradebug', 'snippets')
  }

  /** The root, created, and its real path (macOS tmp and symlinked homes resolve) */
  private async root(scope: SnippetScope, projectId?: string): Promise<string> {
    const root = this.rootPath(scope, projectId)
    try {
      await fs.mkdir(root, { recursive: true })
    } catch (e) {
      throw this.writeError(e, root)
    }
    return fs.realpath(root)
  }

  private async folderDir(scope: SnippetScope, folder: string | null, projectId?: string) {
    if (folder !== null && !isSlug(folder)) throw fail('invalid', 'folder name')
    const root = await this.root(scope, projectId)
    if (folder === null) return root
    const dir = join(root, folder)
    try {
      const st = await fs.lstat(dir)
      if (st.isSymbolicLink() || !st.isDirectory()) throw fail('escape', 'folder is not a folder')
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('escape:')) throw e
      // missing: created on write
    }
    return dir
  }

  private async resolve(ref: SnippetRef): Promise<string> {
    if (!ref || !isSlug(ref.slug)) throw fail('invalid', 'snippet name')
    const dir = await this.folderDir(ref.scope, ref.folder, ref.projectId)
    const file = join(dir, `${ref.slug}.php`)
    try {
      if ((await fs.lstat(file)).isSymbolicLink()) throw fail('escape', 'snippet is a link')
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('escape:')) throw e
    }
    return file
  }

  private writeError(e: unknown, path: string): Error {
    const code = (e as NodeJS.ErrnoException)?.code
    if (code === 'EEXIST') return fail('exists', path)
    if (code === 'EACCES' || code === 'EROFS' || code === 'EPERM') {
      return fail('unwritable', dirname(path))
    }
    return e instanceof Error ? e : new Error(String(e))
  }

  async list(scope: SnippetScope, projectId?: string): Promise<SnippetListing> {
    const rootPath = this.rootPath(scope, projectId)
    if (!(await exists(rootPath))) return { folders: [], snippets: [] }
    const root = await fs.realpath(rootPath)
    const folders: SnippetFolderEntry[] = []
    const snippets: SnippetEntry[] = []
    const readDir = async (dir: string, folder: string | null): Promise<void> => {
      for (const d of await fs.readdir(dir, { withFileTypes: true })) {
        if (d.isSymbolicLink()) continue
        if (d.isDirectory() && folder === null && isSlug(d.name)) {
          folders.push({ scope, slug: d.name, name: nameFromSlug(d.name) })
          await readDir(join(dir, d.name), d.name)
          continue
        }
        if (!d.isFile() || !d.name.endsWith('.php')) continue
        const slug = d.name.slice(0, -4)
        if (!isSlug(slug)) continue
        const entry: SnippetEntry = {
          scope,
          ...(scope === 'project' ? { projectId } : {}),
          folder,
          slug,
          name: nameFromSlug(slug),
          firstLine: '',
          fields: 0
        }
        try {
          const file = join(dir, d.name)
          if ((await fs.stat(file)).size > MAX_READ) throw new Error('too big')
          const code = await fs.readFile(file, 'utf8')
          entry.firstLine = firstLine(code)
          entry.fields = fieldCount(code)
        } catch {
          entry.unreadable = true
        }
        snippets.push(entry)
      }
    }
    await readDir(root, null)
    folders.sort((a, b) => a.name.localeCompare(b.name))
    snippets.sort((a, b) => a.name.localeCompare(b.name))
    return { folders, snippets }
  }

  async read(ref: SnippetRef): Promise<string> {
    return fs.readFile(await this.resolve(ref), 'utf8')
  }

  /** With create, an existing file is refused (a new snippet never replaces another) */
  async write(ref: SnippetRef, code: string, opts: { create?: boolean } = {}): Promise<void> {
    const file = await this.resolve(ref)
    try {
      await fs.mkdir(dirname(file), { recursive: true })
      await fs.writeFile(file, code, { encoding: 'utf8', flag: opts.create ? 'wx' : 'w' })
    } catch (e) {
      throw this.writeError(e, file)
    }
  }

  private async relocate(from: SnippetRef, to: SnippetRef, copy: boolean): Promise<SnippetRef> {
    const src = await this.resolve(from)
    const dest = await this.resolve(to)
    if (await exists(dest)) throw fail('exists', dest)
    try {
      await fs.mkdir(dirname(dest), { recursive: true })
      if (copy) await fs.copyFile(src, dest, FS.COPYFILE_EXCL)
      else await fs.rename(src, dest)
    } catch (e) {
      throw this.writeError(e, dest)
    }
    return to
  }

  rename(ref: SnippetRef, slug: string): Promise<SnippetRef> {
    return this.relocate(ref, { ...ref, slug }, false)
  }

  move(ref: SnippetRef, folder: string | null): Promise<SnippetRef> {
    return this.relocate(ref, { ...ref, folder }, false)
  }

  /** A copy in the other (or the same) scope; into `folder` when given, else the same folder name */
  copy(
    ref: SnippetRef,
    toScope: SnippetScope,
    projectId?: string,
    folder?: string | null
  ): Promise<SnippetRef> {
    const into = folder === undefined ? ref.folder : folder
    const to: SnippetRef =
      toScope === 'project'
        ? { scope: 'project', projectId, folder: into, slug: ref.slug }
        : { scope: 'global', folder: into, slug: ref.slug }
    return this.relocate(ref, to, true)
  }

  async createFolder(scope: SnippetScope, slug: string, projectId?: string): Promise<void> {
    const dir = await this.folderDir(scope, slug, projectId)
    if (await exists(dir)) throw fail('exists', dir)
    try {
      await fs.mkdir(dir)
    } catch (e) {
      throw this.writeError(e, dir)
    }
  }

  async renameFolder(
    scope: SnippetScope,
    slug: string,
    newSlug: string,
    projectId?: string
  ): Promise<void> {
    const from = await this.folderDir(scope, slug, projectId)
    const to = await this.folderDir(scope, newSlug, projectId)
    if (await exists(to)) throw fail('exists', to)
    try {
      await fs.rename(from, to)
    } catch (e) {
      throw this.writeError(e, to)
    }
  }

  async trash(target: SnippetRef | SnippetFolderRef): Promise<void> {
    const path =
      'slug' in target
        ? await this.resolve(target)
        : await this.folderDir(target.scope, target.folder, target.projectId)
    await this.deps.trash(path)
  }

  /** The path to reveal in Finder, for a ref that resolves */
  async pathOf(ref: SnippetRef): Promise<string> {
    return this.resolve(ref)
  }

  /**
   * The old snippets.json, once: every snippet becomes a file under everywhere (folders by name,
   * -2, -3 on a clash), then the JSON becomes .bak. A file already holding the same code (a run
   * that stopped half-way) is kept rather than written again. Any failure leaves the JSON.
   */
  async convertLegacy(jsonPath: string): Promise<{ converted: number } | null> {
    let data: {
      snippets?: { title?: string; code?: string; folderId?: string | null }[]
      folders?: { id: string; name: string }[]
    }
    try {
      data = JSON.parse(await fs.readFile(jsonPath, 'utf8'))
    } catch {
      return null
    }
    const snippets = Array.isArray(data.snippets) ? data.snippets : []
    if (snippets.length === 0) return null
    const folderSlug = new Map(
      (data.folders ?? []).map((f) => [f.id, slugify(f.name ?? '') || null])
    )
    let converted = 0
    for (const s of snippets) {
      const code = String(s.code ?? '')
      const folder = (s.folderId && folderSlug.get(s.folderId)) || null
      const base = slugify(String(s.title ?? '')) || 'snippet'
      for (let n = 1; ; n++) {
        const slug = n === 1 ? base : `${base.slice(0, 76)}-${n}`
        const ref: SnippetRef = { scope: 'global', folder, slug }
        const file = await this.resolve(ref)
        if (await exists(file)) {
          if ((await fs.readFile(file, 'utf8')) === code) break
          continue
        }
        await this.write(ref, code, { create: true })
        break
      }
      converted++
    }
    await fs.rename(jsonPath, `${jsonPath}.bak`)
    return { converted }
  }
}

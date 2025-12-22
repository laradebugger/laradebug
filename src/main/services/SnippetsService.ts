import Store from 'electron-store'
import { randomUUID } from 'crypto'
import type { Snippet, SnippetFolder } from '../../shared/types'

interface SnippetsStore {
  snippets: Snippet[]
  folders: SnippetFolder[]
  nextSnippetId: number
  migrated?: boolean
}

// Legacy snippet type for migration
interface LegacySnippet {
  id: number
  title: string
  code: string
  tags: string[]
  createdAt: string
}

export class SnippetsService {
  private store: Store<SnippetsStore>

  constructor() {
    this.store = new Store<SnippetsStore>({
      name: 'snippets',
      defaults: {
        snippets: [],
        folders: [],
        nextSnippetId: 1,
        migrated: false
      }
    })

    // Run migration on startup
    this.migrateTagsToFolders()
  }

  /**
   * Migrate legacy tag-based snippets to folder-based structure
   */
  private migrateTagsToFolders(): void {
    // Check if already migrated
    if (this.store.get('migrated', false)) return

    const snippets = this.store.get('snippets', []) as unknown as LegacySnippet[]

    // Check if there are any snippets with tags (legacy format)
    const hasLegacySnippets = snippets.some((s) => Array.isArray(s.tags))
    if (!hasLegacySnippets) {
      this.store.set('migrated', true)
      return
    }

    // Get unique tags
    const allTags = new Set<string>()
    snippets.forEach((s) => {
      if (Array.isArray(s.tags)) {
        s.tags.forEach((t) => allTags.add(t))
      }
    })

    // Create folder for each tag
    const folders: SnippetFolder[] = []
    const tagToFolderId = new Map<string, string>()

    let order = 0
    allTags.forEach((tag) => {
      const folder: SnippetFolder = {
        id: randomUUID(),
        name: tag,
        order: order++,
        createdAt: new Date().toISOString()
      }
      folders.push(folder)
      tagToFolderId.set(tag, folder.id)
    })

    // Update snippets with folderId (use first tag)
    const updatedSnippets: Snippet[] = snippets.map((s) => ({
      id: s.id,
      title: s.title,
      code: s.code,
      folderId: Array.isArray(s.tags) && s.tags[0] ? (tagToFolderId.get(s.tags[0]) ?? null) : null,
      createdAt: s.createdAt
    }))

    this.store.set('folders', folders)
    this.store.set('snippets', updatedSnippets)
    this.store.set('migrated', true)

    console.log(
      `Migrated ${snippets.length} snippets and created ${folders.length} folders from tags`
    )
  }

  // ============ Snippet Methods ============

  getAll(): Snippet[] {
    return this.store
      .get('snippets', [])
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }

  save(snippet: Omit<Snippet, 'id' | 'createdAt'>): Snippet {
    const snippets = this.store.get('snippets', [])
    const nextId = this.store.get('nextSnippetId', 1)

    const newSnippet: Snippet = {
      id: nextId,
      title: snippet.title,
      code: snippet.code,
      folderId: snippet.folderId,
      createdAt: new Date().toISOString()
    }

    snippets.push(newSnippet)
    this.store.set('snippets', snippets)
    this.store.set('nextSnippetId', nextId + 1)

    return newSnippet
  }

  update(id: number, updates: Partial<Omit<Snippet, 'id' | 'createdAt'>>): Snippet | null {
    const snippets = this.store.get('snippets', [])
    const index = snippets.findIndex((s) => s.id === id)

    if (index === -1) return null

    const existing = snippets[index]
    const updated: Snippet = {
      ...existing,
      title: updates.title ?? existing.title,
      code: updates.code ?? existing.code,
      folderId: updates.folderId !== undefined ? updates.folderId : existing.folderId
    }

    snippets[index] = updated
    this.store.set('snippets', snippets)

    return updated
  }

  getById(id: number): Snippet | null {
    const snippets = this.store.get('snippets', [])
    return snippets.find((s) => s.id === id) || null
  }

  delete(id: number): void {
    const snippets = this.store.get('snippets', [])
    const filtered = snippets.filter((s) => s.id !== id)
    this.store.set('snippets', filtered)
  }

  search(query: string): Snippet[] {
    const snippets = this.getAll()
    const lowerQuery = query.toLowerCase()

    return snippets.filter(
      (s) => s.title.toLowerCase().includes(lowerQuery) || s.code.toLowerCase().includes(lowerQuery)
    )
  }

  moveSnippet(snippetId: number, folderId: string | null): Snippet | null {
    return this.update(snippetId, { folderId })
  }

  getByFolder(folderId: string | null): Snippet[] {
    const snippets = this.getAll()
    return snippets.filter((s) => s.folderId === folderId)
  }

  // ============ Folder Methods ============

  getFolders(): SnippetFolder[] {
    return this.store.get('folders', []).sort((a, b) => a.order - b.order)
  }

  createFolder(name: string): SnippetFolder {
    const folders = this.store.get('folders', [])

    const newFolder: SnippetFolder = {
      id: randomUUID(),
      name,
      order: folders.length,
      createdAt: new Date().toISOString()
    }

    folders.push(newFolder)
    this.store.set('folders', folders)

    return newFolder
  }

  renameFolder(id: string, name: string): SnippetFolder | null {
    const folders = this.store.get('folders', [])
    const index = folders.findIndex((f) => f.id === id)

    if (index === -1) return null

    folders[index] = { ...folders[index], name }
    this.store.set('folders', folders)

    return folders[index]
  }

  deleteFolder(id: string): void {
    // Delete all snippets in the folder
    const snippets = this.store.get('snippets', [])
    const filteredSnippets = snippets.filter((s) => s.folderId !== id)
    this.store.set('snippets', filteredSnippets)

    // Delete the folder
    const folders = this.store.get('folders', [])
    const filteredFolders = folders.filter((f) => f.id !== id)
    this.store.set('folders', filteredFolders)
  }

  getFolderById(id: string): SnippetFolder | null {
    const folders = this.store.get('folders', [])
    return folders.find((f) => f.id === id) || null
  }
}

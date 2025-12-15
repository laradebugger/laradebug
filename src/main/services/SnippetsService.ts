import Store from 'electron-store'

export interface Snippet {
  id: number
  title: string
  code: string
  tags: string[]
  createdAt: string
}

interface SnippetsStore {
  snippets: Snippet[]
  nextId: number
}

export class SnippetsService {
  private store: Store<SnippetsStore>

  constructor() {
    this.store = new Store<SnippetsStore>({
      name: 'snippets',
      defaults: {
        snippets: [],
        nextId: 1
      }
    })
  }

  getAll(): Snippet[] {
    return this.store
      .get('snippets', [])
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
  }

  save(snippet: Omit<Snippet, 'id' | 'createdAt'>): Snippet {
    const snippets = this.store.get('snippets', [])
    const nextId = this.store.get('nextId', 1)

    const newSnippet: Snippet = {
      id: nextId,
      title: snippet.title,
      code: snippet.code,
      tags: snippet.tags,
      createdAt: new Date().toISOString()
    }

    snippets.push(newSnippet)
    this.store.set('snippets', snippets)
    this.store.set('nextId', nextId + 1)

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
      tags: updates.tags ?? existing.tags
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
      (s) =>
        s.title.toLowerCase().includes(lowerQuery) ||
        s.code.toLowerCase().includes(lowerQuery) ||
        s.tags.some((t) => t.toLowerCase().includes(lowerQuery))
    )
  }

  getByTag(tag: string): Snippet[] {
    const snippets = this.getAll()
    return snippets.filter((s) => s.tags.includes(tag))
  }

  getAllTags(): string[] {
    const snippets = this.getAll()
    const tagSet = new Set<string>()

    for (const snippet of snippets) {
      for (const tag of snippet.tags) {
        tagSet.add(tag)
      }
    }

    return Array.from(tagSet).sort()
  }
}

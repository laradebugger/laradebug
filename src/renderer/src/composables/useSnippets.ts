import { ref, computed, onMounted } from 'vue'
import type { Snippet, SnippetFolder } from '../types'

const snippets = ref<Snippet[]>([])
const folders = ref<SnippetFolder[]>([])
const expandedFolders = ref<Set<string>>(new Set())
const isLoading = ref(false)
const error = ref<string | null>(null)
const searchQuery = ref('')

export function useSnippets() {
  async function loadSnippets(): Promise<void> {
    isLoading.value = true
    error.value = null

    try {
      const [loadedSnippets, loadedFolders] = await Promise.all([
        window.electronAPI.getSnippets(),
        window.electronAPI.getSnippetFolders()
      ])
      snippets.value = loadedSnippets
      folders.value = loadedFolders

      // Auto-expand all folders by default
      expandedFolders.value = new Set(loadedFolders.map((f) => f.id))
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to load snippets'
      console.error('Failed to load snippets:', e)
    } finally {
      isLoading.value = false
    }
  }

  async function saveSnippet(snippet: Omit<Snippet, 'id' | 'createdAt'>): Promise<Snippet | null> {
    try {
      const saved = await window.electronAPI.saveSnippet(snippet)
      snippets.value.unshift(saved)
      return saved
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to save snippet'
      console.error('Failed to save snippet:', e)
      return null
    }
  }

  async function updateSnippet(
    id: number,
    updates: Partial<Omit<Snippet, 'id' | 'createdAt'>>
  ): Promise<Snippet | null> {
    try {
      const updated = await window.electronAPI.updateSnippet(id, updates)
      if (updated) {
        const index = snippets.value.findIndex((s) => s.id === id)
        if (index !== -1) {
          snippets.value[index] = updated
        }
      }
      return updated
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to update snippet'
      console.error('Failed to update snippet:', e)
      return null
    }
  }

  async function deleteSnippet(id: number): Promise<boolean> {
    try {
      await window.electronAPI.deleteSnippet(id)
      snippets.value = snippets.value.filter((s) => s.id !== id)
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to delete snippet'
      console.error('Failed to delete snippet:', e)
      return false
    }
  }

  async function moveSnippet(snippetId: number, folderId: string | null): Promise<boolean> {
    try {
      const updated = await window.electronAPI.moveSnippet(snippetId, folderId)
      if (updated) {
        const index = snippets.value.findIndex((s) => s.id === snippetId)
        if (index !== -1) {
          snippets.value[index] = updated
        }
      }
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to move snippet'
      console.error('Failed to move snippet:', e)
      return false
    }
  }

  // ============ Folder Methods ============

  async function createFolder(name: string): Promise<SnippetFolder | null> {
    try {
      const folder = await window.electronAPI.createSnippetFolder(name)
      folders.value.push(folder)
      expandedFolders.value.add(folder.id)
      return folder
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to create folder'
      console.error('Failed to create folder:', e)
      return null
    }
  }

  async function renameFolder(id: string, name: string): Promise<SnippetFolder | null> {
    try {
      const updated = await window.electronAPI.renameSnippetFolder(id, name)
      if (updated) {
        const index = folders.value.findIndex((f) => f.id === id)
        if (index !== -1) {
          folders.value[index] = updated
        }
      }
      return updated
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to rename folder'
      console.error('Failed to rename folder:', e)
      return null
    }
  }

  async function deleteFolder(id: string): Promise<boolean> {
    try {
      await window.electronAPI.deleteSnippetFolder(id)
      folders.value = folders.value.filter((f) => f.id !== id)
      // Also remove snippets that were in this folder from local state
      snippets.value = snippets.value.filter((s) => s.folderId !== id)
      expandedFolders.value.delete(id)
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to delete folder'
      console.error('Failed to delete folder:', e)
      return false
    }
  }

  function toggleFolder(folderId: string): void {
    if (expandedFolders.value.has(folderId)) {
      expandedFolders.value.delete(folderId)
    } else {
      expandedFolders.value.add(folderId)
    }
    // Trigger reactivity
    expandedFolders.value = new Set(expandedFolders.value)
  }

  function isExpanded(folderId: string): boolean {
    return expandedFolders.value.has(folderId)
  }

  // ============ Computed Properties ============

  // Get snippets grouped by folder
  const snippetsByFolder = computed(() => {
    const map = new Map<string | null, Snippet[]>()
    snippets.value.forEach((s) => {
      const list = map.get(s.folderId) || []
      list.push(s)
      map.set(s.folderId, list)
    })
    return map
  })

  // Get snippets at root level (no folder)
  const rootSnippets = computed(() => {
    return snippets.value.filter((s) => s.folderId === null)
  })

  // Get snippets in a specific folder
  function getSnippetsInFolder(folderId: string): Snippet[] {
    return snippetsByFolder.value.get(folderId) || []
  }

  // Get folder by ID
  function getFolderById(folderId: string): SnippetFolder | undefined {
    return folders.value.find((f) => f.id === folderId)
  }

  // Filtered snippets for search (searches all snippets)
  const filteredSnippets = computed(() => {
    if (!searchQuery.value.trim()) return snippets.value
    const q = searchQuery.value.toLowerCase()
    return snippets.value.filter(
      (s) => s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
    )
  })

  function setSearchQuery(query: string): void {
    searchQuery.value = query
  }

  function clearFilters(): void {
    searchQuery.value = ''
  }

  // Load snippets on first use
  onMounted(() => {
    if (snippets.value.length === 0 && folders.value.length === 0) {
      loadSnippets()
    }
  })

  return {
    // State
    snippets,
    folders,
    expandedFolders,
    isLoading,
    error,
    searchQuery,

    // Computed
    snippetsByFolder,
    rootSnippets,
    filteredSnippets,

    // Snippet methods
    loadSnippets,
    saveSnippet,
    updateSnippet,
    deleteSnippet,
    moveSnippet,
    getSnippetsInFolder,

    // Folder methods
    createFolder,
    renameFolder,
    deleteFolder,
    toggleFolder,
    isExpanded,
    getFolderById,

    // Search
    setSearchQuery,
    clearFilters
  }
}

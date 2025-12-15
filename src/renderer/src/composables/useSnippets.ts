import { ref, computed, onMounted } from 'vue'
import type { Snippet } from '../types'

const snippets = ref<Snippet[]>([])
const tags = ref<string[]>([])
const isLoading = ref(false)
const error = ref<string | null>(null)
const searchQuery = ref('')
const selectedTag = ref<string | null>(null)

export function useSnippets() {
  async function loadSnippets(): Promise<void> {
    isLoading.value = true
    error.value = null

    try {
      snippets.value = await window.electronAPI.getSnippets()
      tags.value = await window.electronAPI.getSnippetTags()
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
      // Update tags list
      for (const tag of saved.tags) {
        if (!tags.value.includes(tag)) {
          tags.value.push(tag)
          tags.value.sort()
        }
      }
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
        // Reload tags in case they changed
        tags.value = await window.electronAPI.getSnippetTags()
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
      // Reload tags in case we removed the last snippet with a tag
      tags.value = await window.electronAPI.getSnippetTags()
      return true
    } catch (e) {
      error.value = e instanceof Error ? e.message : 'Failed to delete snippet'
      console.error('Failed to delete snippet:', e)
      return false
    }
  }

  async function searchSnippets(query: string): Promise<Snippet[]> {
    try {
      return await window.electronAPI.searchSnippets(query)
    } catch (e) {
      console.error('Failed to search snippets:', e)
      return []
    }
  }

  const filteredSnippets = computed(() => {
    let result = snippets.value

    // Filter by search query
    if (searchQuery.value.trim()) {
      const query = searchQuery.value.toLowerCase()
      result = result.filter(
        (s) =>
          s.title.toLowerCase().includes(query) ||
          s.code.toLowerCase().includes(query) ||
          s.tags.some((t) => t.toLowerCase().includes(query))
      )
    }

    // Filter by selected tag
    if (selectedTag.value) {
      result = result.filter((s) => s.tags.includes(selectedTag.value!))
    }

    return result
  })

  function setSearchQuery(query: string): void {
    searchQuery.value = query
  }

  function setSelectedTag(tag: string | null): void {
    selectedTag.value = tag
  }

  function clearFilters(): void {
    searchQuery.value = ''
    selectedTag.value = null
  }

  // Load snippets on first use
  onMounted(() => {
    if (snippets.value.length === 0) {
      loadSnippets()
    }
  })

  return {
    snippets,
    filteredSnippets,
    tags,
    isLoading,
    error,
    searchQuery,
    selectedTag,
    loadSnippets,
    saveSnippet,
    updateSnippet,
    deleteSnippet,
    searchSnippets,
    setSearchQuery,
    setSelectedTag,
    clearFilters
  }
}

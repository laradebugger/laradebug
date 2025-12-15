import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { RunHistoryEntry } from '../types'

export const useHistoryStore = defineStore('history', () => {
  const entries = ref<RunHistoryEntry[]>([])
  const isModalOpen = ref(false)
  const isLoading = ref(false)

  async function loadHistory(projectId: string) {
    isLoading.value = true
    try {
      entries.value = await window.electronAPI.getRunHistory(projectId)
    } catch (e) {
      console.error('Failed to load history:', e)
      entries.value = []
    } finally {
      isLoading.value = false
    }
  }

  async function addEntry(
    projectId: string,
    entry: { code: string; output: string; outputFormat: string; executionTime?: number }
  ) {
    try {
      const newEntry = await window.electronAPI.addRunHistory(projectId, entry)
      entries.value.unshift(newEntry)
      // Keep only 5 entries in local state
      if (entries.value.length > 5) {
        entries.value = entries.value.slice(0, 5)
      }
    } catch (e) {
      console.error('Failed to add history entry:', e)
    }
  }

  async function clearHistory(projectId: string) {
    try {
      await window.electronAPI.clearRunHistory(projectId)
      entries.value = []
    } catch (e) {
      console.error('Failed to clear history:', e)
    }
  }

  function openModal() {
    isModalOpen.value = true
  }

  function closeModal() {
    isModalOpen.value = false
  }

  function toggleModal() {
    isModalOpen.value = !isModalOpen.value
  }

  return {
    entries,
    isModalOpen,
    isLoading,
    loadHistory,
    addEntry,
    clearHistory,
    openModal,
    closeModal,
    toggleModal
  }
})

import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { RunHistoryEntry } from '../types'
import { useFileStore } from './fileStore'
import { useSessionStore } from './sessionStore'

export const useHistoryStore = defineStore('history', () => {
  const entries = ref<RunHistoryEntry[]>([])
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

  async function addEntry(projectId: string, entry: Omit<RunHistoryEntry, 'id' | 'timestamp'>) {
    try {
      const newEntry = await window.electronAPI.addRunHistory(projectId, entry)
      entries.value.unshift(newEntry)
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

  // Load from History: the code goes to the Tinker editor, so a file tab in front is left first
  function loadIntoEditor(projectId: string, code: string): void {
    useFileStore().clearActiveFile()
    useSessionStore().updateCode(projectId, code)
  }

  return {
    loadIntoEditor,
    entries,
    isLoading,
    loadHistory,
    addEntry,
    clearHistory
  }
})

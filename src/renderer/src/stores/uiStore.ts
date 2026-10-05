import { defineStore } from 'pinia'
import { ref } from 'vue'

export const useUIStore = defineStore('ui', () => {
  const sidebarCollapsed = ref(false)
  // Code an answer wants in the editor — at the cursor, or in place of everything (Replace);
  // EditorContainer owns the editor and watches this
  const insertRequest = ref<{ code: string; mode: 'cursor' | 'all'; at: number } | null>(null)

  function toggleSidebar(): void {
    sidebarCollapsed.value = !sidebarCollapsed.value
  }

  function requestInsert(code: string, mode: 'cursor' | 'all' = 'cursor'): void {
    insertRequest.value = { code, mode, at: Date.now() }
  }

  function clearInsert(): void {
    insertRequest.value = null
  }

  return { sidebarCollapsed, toggleSidebar, insertRequest, requestInsert, clearInsert }
})

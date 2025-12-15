import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { FileEntry, OpenFile } from '@shared/types'
import { getLanguageFromPath } from '../utils/languageDetection'

export const useFileStore = defineStore('file', () => {
  // State
  const openFiles = ref<OpenFile[]>([])
  const activeFileId = ref<string | null>(null)
  const expandedFolders = ref<Set<string>>(new Set())
  const fileTree = ref<FileEntry[]>([])
  const isLoading = ref(false)
  const currentProjectPath = ref<string | null>(null)

  // Computed
  const activeFile = computed(() => {
    return openFiles.value.find((f) => f.id === activeFileId.value) || null
  })

  const hasUnsavedChanges = computed(() => {
    return openFiles.value.some((f) => f.isDirty)
  })

  // Helper to generate a file ID from path
  function generateFileId(filePath: string): string {
    // Use a simple hash of the path
    let hash = 0
    for (let i = 0; i < filePath.length; i++) {
      const char = filePath.charCodeAt(i)
      hash = (hash << 5) - hash + char
      hash = hash & hash // Convert to 32bit integer
    }
    return `file-${Math.abs(hash)}`
  }

  // Helper to get filename from path
  function getFileName(filePath: string): string {
    const parts = filePath.split(/[/\\]/)
    return parts[parts.length - 1]
  }

  // Load file tree for a project
  async function loadFileTree(projectPath: string): Promise<void> {
    isLoading.value = true
    currentProjectPath.value = projectPath
    expandedFolders.value.clear()

    try {
      fileTree.value = await window.electronAPI.readDirectory(projectPath)
    } catch (error) {
      console.error('Failed to load file tree:', error)
      fileTree.value = []
    } finally {
      isLoading.value = false
    }
  }

  // Toggle folder expansion (lazy load children)
  async function toggleFolder(folderPath: string): Promise<void> {
    if (expandedFolders.value.has(folderPath)) {
      // Collapse
      expandedFolders.value.delete(folderPath)
      // Force reactivity
      expandedFolders.value = new Set(expandedFolders.value)
    } else {
      // Expand - load children if not already loaded
      const entry = findEntry(fileTree.value, folderPath)
      if (entry && entry.isDirectory && !entry.children) {
        try {
          entry.children = await window.electronAPI.readDirectory(folderPath)
        } catch (error) {
          console.error('Failed to load directory:', folderPath, error)
          entry.children = []
        }
      }
      expandedFolders.value.add(folderPath)
      // Force reactivity
      expandedFolders.value = new Set(expandedFolders.value)
    }
  }

  // Find an entry in the tree by path
  function findEntry(entries: FileEntry[], path: string): FileEntry | null {
    for (const entry of entries) {
      if (entry.path === path) return entry
      if (entry.children) {
        const found = findEntry(entry.children, path)
        if (found) return found
      }
    }
    return null
  }

  // Check if a folder is expanded
  function isFolderExpanded(folderPath: string): boolean {
    return expandedFolders.value.has(folderPath)
  }

  // Open a file
  async function openFile(filePath: string): Promise<void> {
    // Check if file is already open
    const existingFile = openFiles.value.find((f) => f.path === filePath)
    if (existingFile) {
      activeFileId.value = existingFile.id
      return
    }

    try {
      const result = await window.electronAPI.readFile(filePath)

      const id = generateFileId(filePath)
      const file: OpenFile = {
        id,
        path: filePath,
        name: getFileName(filePath),
        content: result.content,
        originalContent: result.content,
        language: getLanguageFromPath(filePath),
        isDirty: false
      }

      openFiles.value.push(file)
      activeFileId.value = id
    } catch (error) {
      console.error('Failed to open file:', filePath, error)
    }
  }

  // Close a file
  function closeFile(fileId: string): void {
    const index = openFiles.value.findIndex((f) => f.id === fileId)
    if (index === -1) return

    openFiles.value.splice(index, 1)

    // Update active file if needed
    if (activeFileId.value === fileId) {
      if (openFiles.value.length > 0) {
        // Select the file at the same index, or the last one
        const newIndex = Math.min(index, openFiles.value.length - 1)
        activeFileId.value = openFiles.value[newIndex].id
      } else {
        activeFileId.value = null
      }
    }
  }

  // Close all files
  function closeAllFiles(): void {
    openFiles.value = []
    activeFileId.value = null
  }

  // Set active file
  function setActiveFile(fileId: string): void {
    activeFileId.value = fileId
  }

  // Clear active file (go back to Tinker mode)
  function clearActiveFile(): void {
    activeFileId.value = null
  }

  // Update file content (marks as dirty if changed)
  function updateFileContent(fileId: string, content: string): void {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file) return

    file.content = content
    file.isDirty = content !== file.originalContent
  }

  // Save a file
  async function saveFile(fileId: string): Promise<boolean> {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file) return false

    try {
      const result = await window.electronAPI.writeFile(file.path, file.content)

      if (result.success) {
        file.originalContent = file.content
        file.isDirty = false
        return true
      } else {
        console.error('Failed to save file:', result.error)
        return false
      }
    } catch (error) {
      console.error('Failed to save file:', file.path, error)
      return false
    }
  }

  // Save the active file
  async function saveActiveFile(): Promise<boolean> {
    if (!activeFileId.value) return false
    return saveFile(activeFileId.value)
  }

  // Mark a file as saved (after external save)
  function markAsSaved(fileId: string): void {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (file) {
      file.originalContent = file.content
      file.isDirty = false
    }
  }

  // Reset store when switching projects
  function reset(): void {
    openFiles.value = []
    activeFileId.value = null
    expandedFolders.value.clear()
    fileTree.value = []
    currentProjectPath.value = null
  }

  return {
    // State
    openFiles,
    activeFileId,
    expandedFolders,
    fileTree,
    isLoading,
    currentProjectPath,

    // Computed
    activeFile,
    hasUnsavedChanges,

    // Actions
    loadFileTree,
    toggleFolder,
    isFolderExpanded,
    openFile,
    closeFile,
    closeAllFiles,
    setActiveFile,
    clearActiveFile,
    updateFileContent,
    saveFile,
    saveActiveFile,
    markAsSaved,
    reset
  }
})

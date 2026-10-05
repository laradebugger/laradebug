import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type {
  FileEntry,
  OpenFile,
  GitFileStatus,
  GitStatus,
  FileWatchEvent,
  SnippetRef
} from '@shared/types'
import { nameFromSlug } from '@shared/snippets'
import { useSnippetsStore } from './snippetsStore'
import { notify } from './noticeStore'
import { getLanguageFromPath } from '../utils/languageDetection'
import { useConfirm } from '../composables/useConfirm'

export const useFileStore = defineStore('file', () => {
  // State
  const openFiles = ref<OpenFile[]>([])
  const activeFileId = ref<string | null>(null)
  const expandedFolders = ref<Set<string>>(new Set())
  const fileTree = ref<FileEntry[]>([])
  const isLoading = ref(false)
  const currentProjectPath = ref<string | null>(null)

  // Git state
  const isGitRepo = ref(false)
  const gitBranch = ref<string | null>(null)
  const gitFileStatuses = ref<Record<string, GitFileStatus>>({})
  const showHidden = ref(false)
  const showGitStatus = ref(true)

  // Watcher state
  const isWatching = ref(false)
  const deletedOpenFiles = ref<Set<string>>(new Set())

  // Computed
  const activeFile = computed(() => {
    return openFiles.value.find((f) => f.id === activeFileId.value) || null
  })

  const unsavedCount = computed(() => openFiles.value.filter((f) => f.isDirty).length)

  const hasUnsavedChanges = computed(() => unsavedCount.value > 0)

  // Git status counts
  const gitStatusCount = computed(() => {
    let modified = 0,
      added = 0,
      deleted = 0,
      untracked = 0
    for (const status of Object.values(gitFileStatuses.value)) {
      switch (status) {
        case 'modified':
          modified++
          break
        case 'added':
          added++
          break
        case 'deleted':
          deleted++
          break
        case 'untracked':
          untracked++
          break
      }
    }
    return { modified, added, deleted, untracked }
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
  async function loadFileTree(projectPath: string, preserveExpanded = false): Promise<void> {
    isLoading.value = true
    currentProjectPath.value = projectPath

    // Save expanded folders if preserving
    const previouslyExpanded = preserveExpanded ? new Set(expandedFolders.value) : new Set<string>()

    if (!preserveExpanded) {
      expandedFolders.value.clear()
    }

    try {
      fileTree.value = await window.electronAPI.readDirectory(projectPath)

      // Restore expanded folders - reload their children
      if (preserveExpanded && previouslyExpanded.size > 0) {
        for (const folderPath of previouslyExpanded) {
          const entry = findEntry(fileTree.value, folderPath)
          if (entry && entry.isDirectory) {
            try {
              entry.children = await window.electronAPI.readDirectory(folderPath)
              expandedFolders.value.add(folderPath)
            } catch {
              // Folder might have been deleted
            }
          }
        }
        expandedFolders.value = new Set(expandedFolders.value)
      }

      // Check ignored status for all loaded files
      await updateIgnoredFiles()
    } catch (error) {
      console.error('Failed to load file tree:', error)
      fileTree.value = []
    } finally {
      isLoading.value = false
    }
  }

  // Refresh the current file tree (preserving expanded folders)
  async function refresh(): Promise<void> {
    if (currentProjectPath.value) {
      await loadFileTree(currentProjectPath.value, true)
    }
  }

  // Collect all visible file paths from the tree
  function collectFilePaths(entries: FileEntry[], paths: string[] = []): string[] {
    for (const entry of entries) {
      paths.push(entry.path)
      if (entry.children && expandedFolders.value.has(entry.path)) {
        collectFilePaths(entry.children, paths)
      }
    }
    return paths
  }

  // Update ignored file statuses
  async function updateIgnoredFiles(): Promise<void> {
    if (!currentProjectPath.value || !isGitRepo.value) return

    const filePaths = collectFilePaths(fileTree.value)
    if (filePaths.length === 0) return

    try {
      const ignoredStatuses = await window.electronAPI.gitGetIgnoredFiles(
        currentProjectPath.value,
        filePaths
      )

      // Merge ignored statuses into gitFileStatuses
      gitFileStatuses.value = {
        ...gitFileStatuses.value,
        ...ignoredStatuses
      }
    } catch (error) {
      console.error('Failed to get ignored files:', error)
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

          // Check ignored status for newly loaded children
          if (currentProjectPath.value && isGitRepo.value && entry.children.length > 0) {
            const childPaths = entry.children.map((c) => c.path)
            const ignoredStatuses = await window.electronAPI.gitGetIgnoredFiles(
              currentProjectPath.value,
              childPaths
            )
            gitFileStatuses.value = {
              ...gitFileStatuses.value,
              ...ignoredStatuses
            }
          }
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
        isDirty: false,
        // Binary, oversized and unreadable files come back as a placeholder text
        readOnly: !result.editable
      }

      openFiles.value.push(file)
      activeFileId.value = id
    } catch (error) {
      console.error('Failed to open file:', filePath, error)
    }
  }

  /** A snippet as a tab: read and saved through the snippet IPC (everywhere lives outside the project) */
  // Snippet tabs whose "Keep mine" allows the next save over a version changed on disk
  const overwriteOk = new Set<string>()

  const snippetTabId = (ref: SnippetRef): string =>
    `snippet:${ref.scope}:${ref.projectId ?? ''}:${ref.folder ?? ''}/${ref.slug}`

  async function openSnippet(ref: SnippetRef): Promise<void> {
    const id = snippetTabId(ref)
    if (openFiles.value.some((f) => f.id === id)) {
      activeFileId.value = id
      return
    }
    const content = await window.electronAPI.snippetsRead(ref)
    openFiles.value.push({
      id,
      path: `${ref.folder ? `${ref.folder}/` : ''}${ref.slug}.php`,
      name: nameFromSlug(ref.slug),
      content,
      originalContent: content,
      language: 'php',
      isDirty: false,
      snippet: { ...ref }
    })
    activeFileId.value = id
  }

  /**
   * Open snippet tabs follow a rename or move: `to` maps a tab's ref to its new one (or null to
   * leave it). The tab keeps its edits; ⌘S then writes the new file, never the old one.
   */
  function retargetSnippets(to: (ref: SnippetRef) => SnippetRef | null): void {
    for (const f of openFiles.value) {
      if (!f.snippet) continue
      const next = to(f.snippet)
      if (!next) continue
      const wasActive = activeFileId.value === f.id
      f.snippet = { ...next }
      f.id = snippetTabId(next)
      f.name = nameFromSlug(next.slug)
      f.path = `${next.folder ? `${next.folder}/` : ''}${next.slug}.php`
      if (wasActive) activeFileId.value = f.id
    }
  }

  /** Snippet tabs whose file went to the Trash close, so a save cannot bring it back */
  function closeSnippets(match: (ref: SnippetRef) => boolean): void {
    for (const f of [...openFiles.value]) if (f.snippet && match(f.snippet)) closeFile(f.id)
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

  // Ask before throwing away unsaved edits. Resolves true when it is fine to
  // continue; `action` finishes the sentence "They will be lost if you …".
  async function confirmDiscardChanges(action = 'continue'): Promise<boolean> {
    const count = unsavedCount.value
    if (count === 0) return true
    const what = count === 1 ? '1 file has' : `${count} files have`
    return useConfirm().ask({
      title: 'Unsaved changes',
      message: `${what} unsaved changes. They will be lost if you ${action}.`,
      confirmLabel: 'Discard Changes',
      destructive: true
    })
  }

  // Close one file, asking first when it has unsaved edits. Resolves true when it closed.
  async function requestCloseFile(fileId: string): Promise<boolean> {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file) return false
    if (file.isDirty) {
      const confirmed = await useConfirm().ask({
        title: 'Unsaved changes',
        message: `${file.name} has unsaved changes. They will be lost if you close it.`,
        confirmLabel: 'Close Anyway',
        destructive: true
      })
      if (!confirmed) return false
    }
    closeFile(fileId)
    return true
  }

  // Close all files. Resolves false when the user chose to keep unsaved changes.
  async function closeAllFiles(): Promise<boolean> {
    if (!(await confirmDiscardChanges('close all files'))) return false
    openFiles.value = []
    activeFileId.value = null
    return true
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
    if (!file || file.readOnly) return

    file.content = content
    file.isDirty = content !== file.originalContent
  }

  // Save a file
  async function saveFile(fileId: string): Promise<boolean> {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file || file.readOnly) return false

    if (file.snippet) {
      const ref = { ...file.snippet }
      // A version pulled or edited elsewhere since the tab opened is not overwritten unasked:
      // the tab says "Changed on disk" with Reload and Keep mine
      if (!overwriteOk.has(file.id)) {
        const onDisk = await window.electronAPI.snippetsRead(ref).catch(() => null)
        if (onDisk !== null && onDisk !== file.originalContent) {
          file.changedOnDisk = true
          notify({ kind: 'warning', message: `${file.name} changed on disk since you opened it` })
          return false
        }
      }
      try {
        await window.electronAPI.snippetsWrite(ref, file.content)
      } catch (error) {
        notify({ kind: 'error', message: useSnippetsStore().errorText(error) })
        return false
      }
      overwriteOk.delete(file.id)
      file.originalContent = file.content
      file.isDirty = false
      file.changedOnDisk = false
      // The sidebar's first line and field count follow the saved code
      void useSnippetsStore().refresh()
      return true
    }

    try {
      const result = await window.electronAPI.writeFile(file.path, file.content)

      if (result.success) {
        file.originalContent = file.content
        file.isDirty = false
        file.changedOnDisk = false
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

  // Something else wrote the file: reload a clean tab, flag a dirty one
  async function syncWithDisk(path: string): Promise<void> {
    const file = openFiles.value.find((f) => f.path === path)
    if (!file || file.readOnly) return
    let result
    try {
      result = await window.electronAPI.readFile(path)
    } catch {
      return
    }
    // The echo of the app's own save looks like this
    if (!result.editable || result.content === file.originalContent) return
    if (file.isDirty) {
      file.changedOnDisk = true
      return
    }
    file.content = result.content
    file.originalContent = result.content
  }

  // Replace the tab with what is on disk (the "Reload" choice)
  async function reloadFromDisk(fileId: string): Promise<void> {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file) return
    if (file.snippet) {
      const content = await window.electronAPI.snippetsRead({ ...file.snippet })
      file.content = content
      file.originalContent = content
      file.isDirty = false
      file.changedOnDisk = false
      overwriteOk.delete(file.id)
      return
    }
    const result = await window.electronAPI.readFile(file.path)
    if (!result.editable) return
    file.content = result.content
    file.originalContent = result.content
    file.isDirty = false
    file.changedOnDisk = false
  }

  // Keep the tab's edits; the next save overwrites the disk (the "Keep mine" choice)
  function keepLocalChanges(fileId: string): void {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (!file) return
    file.changedOnDisk = false
    if (file.snippet) overwriteOk.add(file.id)
  }

  // Mark a file as saved (after external save)
  function markAsSaved(fileId: string): void {
    const file = openFiles.value.find((f) => f.id === fileId)
    if (file) {
      file.originalContent = file.content
      file.isDirty = false
    }
  }

  // ============ Git Functions ============

  // Get git status for a specific file
  function getFileGitStatus(filePath: string): GitFileStatus | undefined {
    return gitFileStatuses.value[filePath]
  }

  // Update git status from IPC
  async function updateGitStatus(status: GitStatus): Promise<void> {
    isGitRepo.value = status.isGitRepo
    gitBranch.value = status.branch || null
    gitFileStatuses.value = status.files || {}

    // Also refresh ignored files status
    await updateIgnoredFiles()
  }

  // Toggle visibility of hidden (dotfile) entries
  function toggleShowHidden(): void {
    showHidden.value = !showHidden.value
  }

  // Toggle show git status
  function toggleShowGitStatus(): void {
    showGitStatus.value = !showGitStatus.value
  }

  // ============ Watcher Functions ============

  // Set watching state
  function setWatching(watching: boolean): void {
    isWatching.value = watching
  }

  // Handle file system events from watcher
  async function handleFileChange(event: FileWatchEvent): Promise<void> {
    switch (event.type) {
      case 'add':
      case 'addDir':
        handleFileAdded(event.path, event.isDirectory)
        break
      case 'unlink':
      case 'unlinkDir':
        handleFileDeleted(event.path, event.isDirectory)
        break
      case 'change':
        await syncWithDisk(event.path)
        break
    }
  }

  // Add file/folder to tree
  function handleFileAdded(filePath: string, isDirectory: boolean): void {
    const parentPath = filePath.substring(0, filePath.lastIndexOf('/'))
    const name = filePath.substring(filePath.lastIndexOf('/') + 1)

    // Check if entry already exists to prevent duplicates
    if (parentPath === currentProjectPath.value) {
      if (fileTree.value.some((e) => e.path === filePath)) return
    } else {
      const parent = findEntry(fileTree.value, parentPath)
      if (parent?.children?.some((e) => e.path === filePath)) return
    }

    const newEntry: FileEntry = {
      name,
      path: filePath,
      isDirectory
    }

    // Find parent in tree and add child
    if (parentPath === currentProjectPath.value) {
      // Add to root
      insertSorted(fileTree.value, newEntry)
    } else {
      const parent = findEntry(fileTree.value, parentPath)
      if (parent && parent.isDirectory && parent.children) {
        insertSorted(parent.children, newEntry)
      }
    }
  }

  // Remove file/folder from tree
  function handleFileDeleted(filePath: string, isDirectory: boolean): void {
    const parentPath = filePath.substring(0, filePath.lastIndexOf('/'))

    // Remove from tree
    if (parentPath === currentProjectPath.value) {
      const index = fileTree.value.findIndex((e) => e.path === filePath)
      if (index !== -1) fileTree.value.splice(index, 1)
    } else {
      const parent = findEntry(fileTree.value, parentPath)
      if (parent?.children) {
        const index = parent.children.findIndex((e) => e.path === filePath)
        if (index !== -1) parent.children.splice(index, 1)
      }
    }

    // Check if this was an open file
    const openFile = openFiles.value.find((f) => f.path === filePath)
    if (openFile) {
      deletedOpenFiles.value.add(filePath)
      deletedOpenFiles.value = new Set(deletedOpenFiles.value) // Trigger reactivity
    }

    // Remove from expanded folders if it was a directory
    if (isDirectory) {
      expandedFolders.value.delete(filePath)
      expandedFolders.value = new Set(expandedFolders.value)
    }
  }

  // Insert entry in sorted position (directories first, then alphabetically)
  function insertSorted(entries: FileEntry[], newEntry: FileEntry): void {
    const insertIndex = entries.findIndex((e) => {
      if (newEntry.isDirectory && !e.isDirectory) return true
      if (!newEntry.isDirectory && e.isDirectory) return false
      return newEntry.name.localeCompare(e.name) < 0
    })

    if (insertIndex === -1) {
      entries.push(newEntry)
    } else {
      entries.splice(insertIndex, 0, newEntry)
    }
  }

  // Acknowledge deleted file (user dismissed warning)
  function acknowledgeDeletedFile(filePath: string): void {
    deletedOpenFiles.value.delete(filePath)
    deletedOpenFiles.value = new Set(deletedOpenFiles.value)
    // Close the file
    const file = openFiles.value.find((f) => f.path === filePath)
    if (file) {
      closeFile(file.id)
    }
  }

  // Reset store when switching projects
  function reset(): void {
    openFiles.value = []
    activeFileId.value = null
    expandedFolders.value.clear()
    fileTree.value = []
    currentProjectPath.value = null
    // Reset git state
    isGitRepo.value = false
    gitBranch.value = null
    gitFileStatuses.value = {}
    deletedOpenFiles.value.clear()
    isWatching.value = false
  }

  return {
    openSnippet,
    retargetSnippets,
    closeSnippets,
    // State
    openFiles,
    activeFileId,
    expandedFolders,
    fileTree,
    isLoading,
    currentProjectPath,

    // Git state
    isGitRepo,
    gitBranch,
    gitFileStatuses,
    showHidden,
    showGitStatus,

    // Watcher state
    isWatching,
    deletedOpenFiles,

    // Computed
    activeFile,
    unsavedCount,
    hasUnsavedChanges,
    gitStatusCount,

    // Actions
    loadFileTree,
    refresh,
    reloadFromDisk,
    keepLocalChanges,
    toggleFolder,
    isFolderExpanded,
    openFile,
    closeFile,
    requestCloseFile,
    closeAllFiles,
    confirmDiscardChanges,
    setActiveFile,
    clearActiveFile,
    updateFileContent,
    saveFile,
    saveActiveFile,
    markAsSaved,
    reset,

    // Git actions
    getFileGitStatus,
    updateGitStatus,
    updateIgnoredFiles,
    toggleShowHidden,
    toggleShowGitStatus,

    // Watcher actions
    setWatching,
    handleFileChange,
    acknowledgeDeletedFile
  }
})

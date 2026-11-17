<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  ChevronRight,
  Pencil,
  Trash2,
  FilePlus,
  FolderPlus,
  FolderOpen,
  FileCode,
  Copy,
  FileText,
  Link,
  Home,
  ExternalLink
} from 'lucide-vue-next'
import { useFileStore } from '../../stores/fileStore'
import { notify } from '../../stores/noticeStore'
import type { FileEntry } from '@shared/types'
import { getFileIconPath, getFolderIconPath } from '../../utils/fileIcons'
import ContextMenu from '../UI/ContextMenu.vue'
import type { ContextMenuItem } from '../UI/ContextMenu.vue'
import FileActionModal from '../UI/FileActionModal.vue'
import type { FileActionType } from '../UI/FileActionModal.vue'

const props = defineProps<{
  entry: FileEntry
  depth: number
}>()

const fileStore = useFileStore()

// Context menu state
const showContextMenu = ref(false)
const contextMenuX = ref(0)
const contextMenuY = ref(0)
const isRenaming = ref(false)
const renameValue = ref('')
const renameInputRef = ref<HTMLInputElement | null>(null)

// File action modal state
const showActionModal = ref(false)
const actionModalType = ref<FileActionType>('delete')

const isExpanded = computed(() => fileStore.isFolderExpanded(props.entry.path))

const isActiveFile = computed(() => {
  return fileStore.activeFile?.path === props.entry.path
})

const indentStyle = computed(() => ({
  paddingLeft: `${props.depth * 12 + 8}px`
}))

const nameStyle = computed(() => ({
  color: isActiveFile.value ? 'var(--accent-text)' : 'var(--text-primary)',
  fontFamily: "'Geist Sans', -apple-system, BlinkMacSystemFont, sans-serif",
  fontWeight: 500,
  opacity: isActiveFile.value ? 1 : 0.8,
  lineHeight: 1,
  display: 'flex',
  alignItems: 'center'
}))

// Get icon path from Atom Material Icons
const iconPath = computed(() => {
  if (props.entry.isDirectory) {
    return getFolderIconPath(props.entry.name, isExpanded.value)
  }
  return getFileIconPath(props.entry.name)
})

// Git status for this file
const gitStatus = computed(() => {
  if (!fileStore.showGitStatus) return null
  return fileStore.getFileGitStatus(props.entry.path)
})

// Git status indicator letter
const gitStatusLetter = computed(() => {
  switch (gitStatus.value) {
    case 'modified':
      return 'M'
    case 'added':
      return 'A'
    case 'deleted':
      return 'D'
    case 'untracked':
      return 'U'
    case 'ignored':
      return 'I'
    case 'conflicted':
      return 'C'
    case 'renamed':
      return 'R'
    default:
      return null
  }
})

// Git status color
const gitStatusColor = computed((): string | undefined => {
  switch (gitStatus.value) {
    case 'modified':
      return 'var(--warning-color)'
    case 'added':
      return 'var(--success-color)'
    case 'deleted':
      return 'var(--error-color)'
    case 'untracked':
      return 'var(--text-secondary)'
    case 'ignored':
      return 'var(--text-muted)'
    case 'conflicted':
      return 'var(--error-color)'
    case 'renamed':
      return 'var(--info-color)'
    default:
      return undefined
  }
})

const visibleChildren = computed(() => {
  if (!props.entry.children) return []
  if (fileStore.showHidden) return props.entry.children
  return props.entry.children.filter((child) => !child.name.startsWith('.'))
})

function handleClick(event: MouseEvent) {
  event.stopPropagation()
  if (isRenaming.value) return
  if (props.entry.isDirectory) {
    fileStore.toggleFolder(props.entry.path)
  } else {
    fileStore.openFile(props.entry.path)
  }
}

function handleContextMenu(event: MouseEvent) {
  event.preventDefault()
  event.stopPropagation()
  contextMenuX.value = event.clientX
  contextMenuY.value = event.clientY
  showContextMenu.value = true
}

// Context menu items
const contextMenuItems = computed<ContextMenuItem[]>(() => {
  const items: ContextMenuItem[] = []

  // Open in Editor (for files only)
  if (!props.entry.isDirectory) {
    items.push({
      label: 'Open in Editor',
      icon: FileCode,
      action: handleOpenInEditor
    })
    items.push({
      label: 'Open in External Editor',
      icon: ExternalLink,
      action: handleOpenInExternalEditor
    })
    items.push({ label: '', separator: true, action: () => {} })
  }

  if (props.entry.isDirectory) {
    items.push({
      label: 'New File',
      icon: FilePlus,
      action: handleNewFile
    })
    items.push({
      label: 'New Folder',
      icon: FolderPlus,
      action: handleNewFolder
    })
    items.push({ label: '', separator: true, action: () => {} })
  }

  // Copy path options
  items.push({
    label: 'Copy Path',
    icon: Link,
    action: handleCopyFullPath
  })
  items.push({
    label: 'Copy Path from Home',
    icon: Home,
    action: handleCopyHomePath
  })
  items.push({
    label: 'Copy Relative Path',
    icon: Copy,
    action: handleCopyRelativePath
  })
  items.push({
    label: 'Copy Filename',
    icon: FileText,
    action: handleCopyFilename
  })
  items.push({ label: '', separator: true, action: () => {} })

  items.push({
    label: 'Rename',
    icon: Pencil,
    action: startRename
  })
  items.push({
    label: 'Reveal in Finder',
    icon: FolderOpen,
    action: handleShowInFinder
  })
  items.push({ label: '', separator: true, action: () => {} })
  items.push({
    label: 'Delete',
    icon: Trash2,
    action: handleDelete,
    danger: true
  })

  return items
})

function startRename() {
  renameValue.value = props.entry.name
  isRenaming.value = true
  setTimeout(() => {
    renameInputRef.value?.focus()
    renameInputRef.value?.select()
  }, 0)
}

async function handleRenameSubmit() {
  if (!renameValue.value.trim() || renameValue.value === props.entry.name) {
    isRenaming.value = false
    return
  }

  const parentPath = props.entry.path.substring(0, props.entry.path.lastIndexOf('/'))
  const newPath = `${parentPath}/${renameValue.value}`

  const result = await window.electronAPI.renameFile(props.entry.path, newPath)
  if (result.success) {
    fileStore.refresh()
  } else {
    notify({
      kind: 'error',
      scope: 'sidebar',
      message: `Could not rename: ${result.error ?? 'unknown error'}`
    })
  }
  isRenaming.value = false
}

function handleRenameKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    handleRenameSubmit()
  } else if (event.key === 'Escape') {
    isRenaming.value = false
  }
}

function handleDelete() {
  actionModalType.value = 'delete'
  showActionModal.value = true
}

function handleNewFile() {
  actionModalType.value = 'newFile'
  showActionModal.value = true
}

function handleNewFolder() {
  actionModalType.value = 'newFolder'
  showActionModal.value = true
}

async function handleActionConfirm(value?: string) {
  showActionModal.value = false

  if (actionModalType.value === 'delete') {
    const result = await window.electronAPI.deleteFile(props.entry.path)
    if (result.success) {
      fileStore.refresh()
    } else {
      notify({
        kind: 'error',
        scope: 'sidebar',
        message: `Could not move to Trash: ${result.error ?? 'unknown error'}`
      })
    }
  } else if (actionModalType.value === 'newFile' && value) {
    const filePath = `${props.entry.path}/${value}`
    const result = await window.electronAPI.createFile(filePath)
    if (result.success) {
      // Expand folder and open the new file (watcher will add it to tree)
      if (!isExpanded.value) {
        fileStore.toggleFolder(props.entry.path)
      }
      setTimeout(() => fileStore.openFile(filePath), 100)
    } else {
      notify({
        kind: 'error',
        scope: 'sidebar',
        message: `Could not create the file: ${result.error ?? 'unknown error'}`
      })
    }
  } else if (actionModalType.value === 'newFolder' && value) {
    const folderPath = `${props.entry.path}/${value}`
    const result = await window.electronAPI.createFolder(folderPath)
    if (result.success) {
      // Expand parent folder (watcher will add it to tree)
      if (!isExpanded.value) {
        fileStore.toggleFolder(props.entry.path)
      }
    }
  }
}

async function handleShowInFinder() {
  await window.electronAPI.showInFinder(props.entry.path)
}

function handleOpenInEditor() {
  if (!props.entry.isDirectory) {
    fileStore.openFile(props.entry.path)
  }
}

async function handleOpenInExternalEditor() {
  if (!props.entry.isDirectory) {
    const result = await window.electronAPI.openInExternalEditor(props.entry.path)
    if (!result.success && result.error) {
      console.error('Failed to open in external editor:', result.error)
      // Could show a toast notification here if needed
    }
  }
}

function handleCopyFullPath() {
  navigator.clipboard.writeText(props.entry.path)
}

function handleCopyHomePath() {
  // Copy path with ~ for home directory
  const homePath = props.entry.path.replace(/^\/Users\/[^/]+/, '~')
  navigator.clipboard.writeText(homePath)
}

function handleCopyRelativePath() {
  // Get relative path from project root
  const projectPath = fileStore.currentProjectPath
  if (projectPath && props.entry.path.startsWith(projectPath)) {
    const relativePath = props.entry.path.slice(projectPath.length + 1)
    navigator.clipboard.writeText(relativePath)
  } else {
    navigator.clipboard.writeText(props.entry.path)
  }
}

function handleCopyFilename() {
  navigator.clipboard.writeText(props.entry.name)
}
</script>

<template>
  <div class="file-tree-item">
    <!-- Tree Item -->
    <div
      class="flex items-center gap-1.5 py-1.5 pr-2 cursor-pointer transition-colors duration-100 group"
      :class="[isActiveFile ? 'theme-accent-bg' : 'hover:theme-bg-active']"
      :style="[indentStyle, isActiveFile ? { color: 'var(--accent-text)' } : {}]"
      @click="handleClick"
      @contextmenu="handleContextMenu"
    >
      <!-- Chevron (only for directories) -->
      <div class="w-4 h-4 flex items-center justify-center flex-shrink-0">
        <ChevronRight
          v-if="entry.isDirectory"
          class="w-3 h-3 transition-transform duration-150"
          :class="{ 'rotate-90': isExpanded }"
          :style="{ color: isActiveFile ? 'var(--accent-text)' : 'var(--text-muted)' }"
        />
      </div>

      <!-- Icon -->
      <img :src="iconPath" class="file-icon" alt="" />

      <!-- Name or Rename Input -->
      <input
        v-if="isRenaming"
        ref="renameInputRef"
        v-model="renameValue"
        class="flex-1 text-[12px] px-1 py-0.5 rounded theme-bg-tertiary theme-text-primary border theme-edge focus:outline-none focus:theme-edge-focus"
        @blur="handleRenameSubmit"
        @keydown="handleRenameKeydown"
        @click.stop
      />
      <span v-else class="text-[12px] truncate flex-1" :style="nameStyle">
        {{ entry.name }}
      </span>

      <!-- Git Status Indicator -->
      <span
        v-if="gitStatusLetter && !isRenaming"
        class="text-[10px] font-mono font-bold px-1 flex-shrink-0"
        :style="{ color: gitStatusColor }"
        :title="gitStatus || ''"
      >
        {{ gitStatusLetter }}
      </span>
    </div>

    <!-- Children (recursive) -->
    <template v-if="entry.isDirectory && isExpanded && visibleChildren.length > 0">
      <FileTreeItem
        v-for="child in visibleChildren"
        :key="child.path"
        :entry="child"
        :depth="depth + 1"
      />
    </template>

    <!-- Context Menu -->
    <ContextMenu
      :show="showContextMenu"
      :x="contextMenuX"
      :y="contextMenuY"
      :items="contextMenuItems"
      @close="showContextMenu = false"
    />

    <!-- File Action Modal -->
    <FileActionModal
      :show="showActionModal"
      :type="actionModalType"
      :target-name="entry.name"
      :is-directory="entry.isDirectory"
      @close="showActionModal = false"
      @confirm="handleActionConfirm"
    />
  </div>
</template>

<style scoped>
.file-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  object-fit: contain;
}

.file-tree-item {
  user-select: none;
  -webkit-user-select: none;
}
</style>

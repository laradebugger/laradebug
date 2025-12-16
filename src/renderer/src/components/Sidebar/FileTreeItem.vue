<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { useFileStore } from '../../stores/fileStore'
import type { FileEntry } from '@shared/types'
import { getFileIconPath, getFolderIconPath } from '../../utils/fileIcons'

const props = defineProps<{
  entry: FileEntry
  depth: number
}>()

const fileStore = useFileStore()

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
const gitStatusColor = computed(() => {
  switch (gitStatus.value) {
    case 'modified':
      return 'rgb(234, 179, 8)' // yellow/orange
    case 'added':
      return 'rgb(34, 197, 94)' // green
    case 'deleted':
      return 'rgb(239, 68, 68)' // red
    case 'untracked':
      return 'rgb(156, 163, 175)' // gray
    case 'ignored':
      return 'rgb(107, 114, 128)' // darker gray
    case 'conflicted':
      return 'rgb(239, 68, 68)' // red
    case 'renamed':
      return 'rgb(96, 165, 250)' // blue
    default:
      return null
  }
})

// Filter children to hide ignored files if setting is enabled
const visibleChildren = computed(() => {
  if (!props.entry.children) return []
  if (!fileStore.hideGitIgnored) return props.entry.children

  return props.entry.children.filter((child) => {
    const status = fileStore.getFileGitStatus(child.path)
    return status !== 'ignored'
  })
})

function handleClick(event: MouseEvent) {
  event.stopPropagation()
  if (props.entry.isDirectory) {
    fileStore.toggleFolder(props.entry.path)
  } else {
    fileStore.openFile(props.entry.path)
  }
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

      <!-- Name -->
      <span class="text-[12px] truncate flex-1" :style="nameStyle">
        {{ entry.name }}
      </span>

      <!-- Git Status Indicator -->
      <span
        v-if="gitStatusLetter"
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

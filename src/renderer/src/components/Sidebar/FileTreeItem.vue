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
  paddingLeft: `${(props.depth * 12) + 8}px`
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
      :class="[
        isActiveFile ? 'theme-accent-bg' : 'hover:theme-bg-active'
      ]"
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
      <img
        :src="iconPath"
        class="file-icon"
        alt=""
      />

      <!-- Name -->
      <span
        class="text-[12px] truncate flex-1"
        :style="nameStyle"
      >
        {{ entry.name }}
      </span>
    </div>

    <!-- Children (recursive) -->
    <template v-if="entry.isDirectory && isExpanded && entry.children">
      <FileTreeItem
        v-for="child in entry.children"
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

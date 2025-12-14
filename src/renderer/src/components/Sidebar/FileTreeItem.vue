<script setup lang="ts">
import { computed } from 'vue'
import { ChevronRight, Folder, FolderOpen } from 'lucide-vue-next'
import { useFileStore } from '../../stores/fileStore'
import type { FileEntry } from '@shared/types'
// @ts-ignore - file-icons-js doesn't have types
import { getClassWithColor } from 'file-icons-js'
import 'file-icons-js/css/style.css'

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

// Get file icon class from file-icons-js
const fileIconClass = computed(() => {
  if (props.entry.isDirectory) return ''
  return getClassWithColor(props.entry.name) || 'icon default-icon'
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
  <div>
    <!-- Tree Item -->
    <div
      class="flex items-center gap-1.5 py-1 pr-2 cursor-pointer transition-colors duration-100 group"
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
      <template v-if="entry.isDirectory">
        <component
          :is="isExpanded ? FolderOpen : Folder"
          class="w-4 h-4 flex-shrink-0"
          :style="{ color: isActiveFile ? 'var(--accent-text)' : 'var(--text-muted)' }"
        />
      </template>
      <template v-else>
        <i
          :class="[fileIconClass, 'file-icon']"
          :style="isActiveFile ? { color: 'var(--accent-text) !important' } : {}"
        />
      </template>

      <!-- Name -->
      <span
        class="text-[12px] truncate flex-1"
        :style="{ color: isActiveFile ? 'var(--accent-text)' : 'var(--text-primary)' }"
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
  font-size: 16px;
  font-style: normal;
  line-height: 1;
  width: 16px;
  height: 16px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.file-icon::before {
  display: block;
}
</style>

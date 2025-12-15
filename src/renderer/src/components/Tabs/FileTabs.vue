<script setup lang="ts">
import { useFileStore } from '../../stores/fileStore'
import { X } from 'lucide-vue-next'
import { getFileIconPath } from '../../utils/fileIcons'

const fileStore = useFileStore()

async function handleCloseFile(fileId: string) {
  const file = fileStore.openFiles.find(f => f.id === fileId)
  if (file?.isDirty) {
    const confirmed = confirm('This file has unsaved changes. Close anyway?')
    if (!confirmed) return
  }
  fileStore.closeFile(fileId)
}
</script>

<template>
  <div v-if="fileStore.openFiles.length > 0" class="file-tab-bar">
    <div class="tabs-container">
      <div
        v-for="file in fileStore.openFiles"
        :key="file.id"
        :class="['tab', { active: file.id === fileStore.activeFileId }]"
        @click="fileStore.setActiveFile(file.id)"
      >
        <!-- File Icon -->
        <img
          :src="getFileIconPath(file.name)"
          class="tab-file-icon"
          alt=""
        />

        <!-- File Name -->
        <span class="tab-name truncate">{{ file.name }}</span>

        <!-- Dirty Indicator -->
        <span
          v-if="file.isDirty"
          class="dirty-indicator"
          title="Unsaved changes"
        >●</span>

        <!-- Close Button -->
        <button
          class="tab-close"
          @click.stop="handleCloseFile(file.id)"
          title="Close file"
        >
          <X class="w-3 h-3" />
        </button>
      </div>
    </div>

    <!-- Close All Button (optional) -->
    <button
      v-if="fileStore.openFiles.length > 1"
      class="close-all-btn"
      @click="fileStore.closeAllFiles"
      title="Close all files"
    >
      <X class="w-3.5 h-3.5" />
    </button>
  </div>
</template>

<style scoped>
.file-tab-bar {
  display: flex;
  align-items: stretch;
  height: 32px;
  background: var(--bg-tertiary);
  border-bottom: 1px solid var(--border-color);
}

.tabs-container {
  display: flex;
  flex: 1;
  overflow-x: auto;
  overflow-y: hidden;
}

.tabs-container::-webkit-scrollbar {
  height: 0;
}

.tab {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 10px;
  min-width: 80px;
  max-width: 180px;
  background: var(--bg-secondary);
  border: none;
  border-right: 1px solid var(--border-color);
  color: var(--text-primary);
  font-size: 13px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab:hover {
  background: var(--bg-hover);
}

.tab.active {
  background: var(--bg-primary);
  color: var(--text-primary);
  border-bottom: 2px solid var(--accent-color);
}

.tab-name {
  flex: 1;
  text-align: left;
  font-family: 'Geist Sans', -apple-system, BlinkMacSystemFont, sans-serif;
  font-weight: 600;
}

.dirty-indicator {
  color: var(--warning-color, #f59e0b);
  font-size: 10px;
  flex-shrink: 0;
}

.tab-close {
  flex-shrink: 0;
  width: 16px;
  height: 16px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 3px;
  color: var(--text-secondary);
  transition: all 0.15s ease;
}

.tab-close:hover {
  background: var(--bg-active);
  color: var(--text-primary);
}

.close-all-btn {
  flex-shrink: 0;
  width: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  transition: all 0.15s ease;
  border-left: 1px solid var(--border-color);
}

.close-all-btn:hover {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.tab-file-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  object-fit: contain;
}
</style>

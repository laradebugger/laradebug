<script setup lang="ts">
import { useFileStore } from '../../stores/fileStore'
import { X } from 'lucide-vue-next'
// @ts-ignore - file-icons-js doesn't have types
import { getClassWithColor } from 'file-icons-js'
import 'file-icons-js/css/style.css'

const fileStore = useFileStore()

function getFileIconClass(fileName: string): string {
  return getClassWithColor(fileName) || 'icon default-icon'
}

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
        <i
          :class="[getFileIconClass(file.name), 'tab-file-icon']"
          :style="file.id === fileStore.activeFileId ? { color: 'var(--text-primary) !important' } : {}"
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
  background: transparent;
  border: none;
  border-right: 1px solid var(--border-color);
  color: var(--text-secondary);
  font-size: 11px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.tab:hover {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.tab.active {
  background: var(--bg-primary);
  color: var(--text-primary);
  border-bottom: 2px solid var(--accent-color);
}

.tab-name {
  flex: 1;
  text-align: left;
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
  opacity: 0;
  color: var(--text-muted);
  transition: all 0.15s ease;
}

.tab:hover .tab-close {
  opacity: 0.6;
}

.tab-close:hover {
  opacity: 1 !important;
  background: var(--border-color);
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
  font-size: 14px;
  font-style: normal;
  line-height: 1;
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.tab-file-icon::before {
  display: block;
}
</style>

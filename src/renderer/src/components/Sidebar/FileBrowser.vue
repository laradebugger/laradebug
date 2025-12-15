<script setup lang="ts">
import { watch } from 'vue'
import { ArrowLeft, RefreshCw } from 'lucide-vue-next'
import { useFileStore } from '../../stores/fileStore'
import { useProjectStore } from '../../stores/projectStore'
import FileTreeItem from './FileTreeItem.vue'

const emit = defineEmits<{
  back: []
}>()

const fileStore = useFileStore()
const projectStore = useProjectStore()

// Load file tree when project changes
watch(
  () => projectStore.activeProject,
  (project) => {
    if (project) {
      fileStore.loadFileTree(project.path)
    }
  },
  { immediate: true }
)

function handleBack() {
  fileStore.reset()
  emit('back')
}

function refreshTree() {
  if (projectStore.activeProject) {
    fileStore.loadFileTree(projectStore.activeProject.path)
  }
}
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Section Header -->
    <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click.stop="handleBack"
          title="Back to projects"
        >
          <ArrowLeft class="w-4 h-4" />
        </button>
        <span class="text-[11px] font-semibold uppercase tracking-wide theme-text-muted"
          >Files</span
        >
      </div>
      <button
        class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
        @click="refreshTree"
        title="Refresh file tree"
        :disabled="fileStore.isLoading"
      >
        <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': fileStore.isLoading }" />
      </button>
    </div>

    <!-- Project Name -->
    <div class="px-4 py-2 border-b theme-border theme-bg-secondary">
      <span class="text-xs font-medium theme-text-primary truncate block">
        {{ projectStore.activeProject?.name }}
      </span>
      <span class="text-[10px] theme-text-muted truncate block">
        {{ projectStore.activeProject?.path }}
      </span>
    </div>

    <!-- Loading State -->
    <div
      v-if="fileStore.isLoading && fileStore.fileTree.length === 0"
      class="p-6 text-center theme-text-muted"
    >
      <RefreshCw class="w-5 h-5 mx-auto mb-2 animate-spin" />
      <span class="text-xs">Loading files...</span>
    </div>

    <!-- Empty State -->
    <div v-else-if="fileStore.fileTree.length === 0" class="p-6 text-center theme-text-muted">
      <p class="text-xs">No files found</p>
    </div>

    <!-- File Tree -->
    <div v-else class="flex-1 overflow-y-auto py-1">
      <FileTreeItem
        v-for="entry in fileStore.fileTree"
        :key="entry.path"
        :entry="entry"
        :depth="0"
      />
    </div>
  </div>
</template>

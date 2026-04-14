<script setup lang="ts">
import { ref, watch, onUnmounted, toRaw } from 'vue'
import { X, Database, RefreshCw } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import DatabaseSidebar from './DatabaseSidebar.vue'
import DatabaseToolbar from './DatabaseToolbar.vue'
import DatabaseGrid from './DatabaseGrid.vue'
import DatabasePagination from './DatabasePagination.vue'
import RowInspectorModal from './RowInspectorModal.vue'

const emit = defineEmits<{
  close: []
}>()

const databaseStore = useDatabaseStore()
const projectStore = useProjectStore()
const sessionStore = useSessionStore()

// Sidebar resize state
const sidebarWidth = ref(192) // 12rem = 192px (w-48)
const isResizing = ref(false)
const MIN_SIDEBAR_WIDTH = 120
const MAX_SIDEBAR_WIDTH = 400

// Initialize when project, execution target, or SSH configs change
watch(
  [() => projectStore.activeProject?.path, () => sessionStore.activeSession?.executionTarget, () => projectStore.activeProject?.sshConfigs],
  async ([path, target, sshConfigs]) => {
    if (path) {
      const sshConfig = target && target !== 'local' ? sshConfigs?.find((c) => c.id === target) : null
      const sshForDb = sshConfig ? toRaw(sshConfig) : null
      databaseStore.setProjectPath(path, sshForDb)
      await databaseStore.loadConnectionInfo()
      await databaseStore.loadTables()
    }
  },
  { immediate: true, deep: true }
)

function handleClose() {
  databaseStore.closePanel()
  emit('close')
}

async function handleRefresh() {
  await databaseStore.refresh()
}

// Resize handlers
function startResize(e: MouseEvent) {
  e.preventDefault()
  isResizing.value = true
  document.addEventListener('mousemove', onResize)
  document.addEventListener('mouseup', stopResize)
  document.body.style.cursor = 'col-resize'
  document.body.style.userSelect = 'none'
}

function onResize(e: MouseEvent) {
  if (!isResizing.value) return

  const container = document.querySelector('.database-panel-content')
  if (!container) return

  const containerRect = container.getBoundingClientRect()
  const newWidth = e.clientX - containerRect.left

  sidebarWidth.value = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, newWidth))
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
  document.body.style.cursor = ''
  document.body.style.userSelect = ''
}

onUnmounted(() => {
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
})
</script>

<template>
  <div class="flex flex-col h-full theme-bg-secondary overflow-hidden">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border flex-shrink-0"
    >
      <div class="flex items-center gap-2">
        <Database class="w-4 h-4 theme-text-muted" />
        <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Database</span>
        <span v-if="databaseStore.connectionInfo" class="text-xs theme-text-muted">
          {{ databaseStore.connectionInfo.database }}
          <span class="opacity-60">({{ databaseStore.connectionInfo.driver }})</span>
        </span>
      </div>
      <div class="flex items-center gap-1">
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          title="Refresh"
          :disabled="databaseStore.isLoadingData || databaseStore.isLoadingTables"
          @click="handleRefresh"
        >
          <RefreshCw
            class="w-3.5 h-3.5"
            :class="{
              'animate-spin': databaseStore.isLoadingData || databaseStore.isLoadingTables
            }"
          />
        </button>
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          title="Close"
          @click="handleClose"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div class="database-panel-content flex flex-1 overflow-hidden">
      <!-- Sidebar (tables list) -->
      <DatabaseSidebar
        class="border-r theme-border flex-shrink-0"
        :style="{ width: sidebarWidth + 'px' }"
      />

      <!-- Resize handle -->
      <div
        class="w-1 flex-shrink-0 cursor-col-resize hover:bg-purple-500/50 transition-colors"
        :class="{ 'bg-purple-500/50': isResizing }"
        @mousedown="startResize"
      />

      <!-- Main content (data grid) -->
      <div class="flex-1 flex flex-col overflow-hidden">
        <!-- Toolbar -->
        <DatabaseToolbar />

        <!-- Error message -->
        <div
          v-if="databaseStore.error"
          class="px-3 py-2 text-xs text-red-400 bg-red-900/20 border-b theme-border"
        >
          {{ databaseStore.error }}
        </div>

        <!-- Data grid -->
        <DatabaseGrid class="flex-1" />

        <!-- Pagination -->
        <DatabasePagination v-if="databaseStore.totalRows > 0" />
      </div>
    </div>

    <!-- Row Inspector Modal -->
    <RowInspectorModal />
  </div>
</template>

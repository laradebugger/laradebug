<script setup lang="ts">
import { ref, watch, onUnmounted, toRaw } from 'vue'
import { X, Database, RefreshCw } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import DatabaseSidebar from './DatabaseSidebar.vue'
import DatabaseToolbar from './DatabaseToolbar.vue'
import DatabaseGrid from './DatabaseGrid.vue'
import DatabasePagination from './DatabasePagination.vue'
import RowInspectorModal from './RowInspectorModal.vue'
import NoticeBar from '../UI/NoticeBar.vue'
import type { AvailableConnection } from '@shared/types'

const emit = defineEmits<{
  close: []
}>()

const databaseStore = useDatabaseStore()
const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const settingsStore = useSettingsStore()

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
      if (settingsStore.settings.featureFlags?.databaseConnectionSwitcher) {
        await databaseStore.loadAvailableConnections()
      }
    }
  },
  { immediate: true, deep: true }
)

// React to feature flag toggle while panel is open
watch(
  () => settingsStore.settings.featureFlags?.databaseConnectionSwitcher,
  async (enabled) => {
    if (enabled && databaseStore.availableConnections.length === 0 && projectStore.activeProject?.path) {
      await databaseStore.loadAvailableConnections()
    }
  }
)

function handleClose() {
  databaseStore.closePanel()
  emit('close')
}

async function handleRefresh() {
  await databaseStore.refresh()
}

function handleConnectionChange(event: Event) {
  const target = event.target as HTMLSelectElement
  const connName = target.value
  const conn = databaseStore.availableConnections.find((c: AvailableConnection) => c.name === connName) ?? null
  databaseStore.switchConnection(conn)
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
        <!-- Connection switcher dropdown (when feature flag enabled) -->
        <select
          v-if="settingsStore.settings.featureFlags?.databaseConnectionSwitcher && databaseStore.availableConnections.length > 0"
          :value="databaseStore.selectedConnection?.name || databaseStore.defaultConnectionName"
          @change="handleConnectionChange"
          class="text-xs theme-bg-tertiary border theme-border rounded px-2 py-0.5 theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer max-w-[250px]"
        >
          <optgroup
            v-for="group in (() => {
              const laravel = databaseStore.availableConnections.filter((c: AvailableConnection) => c.isLaravelConnection)
              const discovered = databaseStore.availableConnections.filter((c: AvailableConnection) => !c.isLaravelConnection)
              return [
                { label: 'Connections', items: laravel },
                ...(discovered.length > 0 ? [{ label: 'Discovered', items: discovered }] : [])
              ]
            })()"
            :key="group.label"
            :label="group.label"
          >
            <option
              v-for="conn in group.items"
              :key="conn.name"
              :value="conn.name"
            >
              {{ conn.database || conn.name }} ({{ conn.driver }})
            </option>
          </optgroup>
        </select>
        <!-- Static connection info (default) -->
        <span v-else-if="databaseStore.connectionInfo" class="text-xs theme-text-muted">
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
    <NoticeBar scope="database" />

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

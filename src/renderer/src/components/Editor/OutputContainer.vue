<script setup lang="ts">
import { ref, computed } from 'vue'
import OutputPanel from './OutputPanel.vue'
import HttpPanel from './HttpPanel.vue'
import { useHttpStore } from '../../stores/httpStore'
import { usePanelModeStore } from '../../stores/panelModeStore'
import type { OutputFormat } from '../../types'

const props = defineProps<{
  output: string
  outputFormat?: OutputFormat
  isExecuting?: boolean
  sqlQueryCount?: number
  showSqlPanel?: boolean
}>()

const emit = defineEmits<{
  toggleSql: []
}>()

const httpStore = useHttpStore()
const panelModeStore = usePanelModeStore()

// Vertical split height for HTTP panel (percentage of container)
const httpPanelHeight = ref(50)
const isResizingHttp = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

const MIN_PANEL_HEIGHT = 20 // minimum percentage

// Show HTTP panel: in Static mode always show, in Dynamic mode only when has requests
const showHttpPanel = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, only show if there are HTTP requests
  return httpStore.requestCount > 0
})

// Compute heights based on whether HTTP panel is visible
const outputHeight = computed(() => {
  if (!showHttpPanel.value) return 100
  return 100 - httpPanelHeight.value
})

function startResizeHttp(e: MouseEvent) {
  isResizingHttp.value = true
  document.addEventListener('mousemove', onResizeHttp)
  document.addEventListener('mouseup', stopResizeHttp)
  e.preventDefault()
}

function onResizeHttp(e: MouseEvent) {
  if (!isResizingHttp.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from top
  const posFromTop = ((e.clientY - rect.top) / rect.height) * 100
  // HTTP panel height is remaining space from resize position to bottom
  const newHttpHeight = 100 - posFromTop
  httpPanelHeight.value = Math.max(MIN_PANEL_HEIGHT, Math.min(100 - MIN_PANEL_HEIGHT, newHttpHeight))
}

function stopResizeHttp() {
  isResizingHttp.value = false
  document.removeEventListener('mousemove', onResizeHttp)
  document.removeEventListener('mouseup', stopResizeHttp)
}

function handleCloseHttpPanel() {
  httpStore.setPanelVisible(false)
}
</script>

<template>
  <div
    ref="containerRef"
    class="flex flex-col h-full overflow-hidden"
    :class="{ 'select-none': isResizingHttp }"
  >
    <!-- Output Panel (top) -->
    <div
      class="overflow-hidden flex-shrink-0"
      :style="{ height: `${outputHeight}%` }"
    >
      <OutputPanel
        :output="output"
        :output-format="outputFormat"
        :is-executing="isExecuting"
        :sql-query-count="sqlQueryCount"
        :show-sql-panel="showSqlPanel"
        @toggle-sql="emit('toggleSql')"
      />
    </div>

    <!-- Horizontal Resize Handle (between Output and HTTP) -->
    <div
      v-if="showHttpPanel"
      class="h-1 bg-zinc-800 hover:bg-cyan-400 cursor-row-resize flex-shrink-0 transition-colors relative group"
      @mousedown="startResizeHttp"
    >
      <div class="absolute inset-x-0 -top-1 -bottom-1 group-hover:bg-cyan-400/20"></div>
    </div>

    <!-- HTTP Panel (bottom) -->
    <div
      v-if="showHttpPanel"
      class="overflow-hidden flex-shrink-0"
      :style="{ height: `${httpPanelHeight}%` }"
    >
      <HttpPanel @close="handleCloseHttpPanel" />
    </div>
  </div>
</template>

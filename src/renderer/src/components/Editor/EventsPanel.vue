<script setup lang="ts">
import { ref, computed } from 'vue'
import { X } from 'lucide-vue-next'
import DumpsPanel from '../Mosaic/DumpsPanel.vue'
import LogsPanel from '../Mosaic/LogsPanel.vue'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { usePailStore } from '../../stores/pailStore'

const emit = defineEmits<{
  close: []
}>()

const debuggerStore = useDebuggerStore()
const pailStore = usePailStore()

// Vertical split height for Debugger panel (percentage of container)
const debuggerPanelHeight = ref(50)
const isResizing = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

const MIN_PANEL_HEIGHT = 20 // minimum percentage

// Check if each sub-panel has data
const hasDebuggerData = computed(() => debuggerStore.eventCount > 0)
const hasPailData = computed(() => pailStore.logCount > 0)

// Compute heights - if one panel has no data, the other takes full height
const debuggerHeight = computed(() => {
  if (!hasPailData.value) return 100
  if (!hasDebuggerData.value) return 0
  return debuggerPanelHeight.value
})

const pailHeight = computed(() => {
  if (!hasDebuggerData.value) return 100
  if (!hasPailData.value) return 0
  return 100 - debuggerPanelHeight.value
})

// Show resize handle only when both panels have data
const showResizeHandle = computed(() => hasDebuggerData.value && hasPailData.value)

function startResize(e: MouseEvent) {
  isResizing.value = true
  document.addEventListener('mousemove', onResize)
  document.addEventListener('mouseup', stopResize)
  e.preventDefault()
}

function onResize(e: MouseEvent) {
  if (!isResizing.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from top
  const posFromTop = ((e.clientY - rect.top) / rect.height) * 100
  debuggerPanelHeight.value = Math.max(
    MIN_PANEL_HEIGHT,
    Math.min(100 - MIN_PANEL_HEIGHT, posFromTop)
  )
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
}
</script>

<template>
  <div class="flex flex-col h-full theme-bg-secondary">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border flex-shrink-0"
    >
      <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Events</span>
      <button
        class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
        @click="emit('close')"
        title="Close Events panel"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Content -->
    <div
      ref="containerRef"
      class="flex flex-col flex-1 overflow-hidden"
      :class="{ 'select-none': isResizing }"
    >
      <!-- Debugger Panel (top) -->
      <div
        v-if="hasDebuggerData"
        class="overflow-hidden flex-shrink-0"
        :style="{ height: `${debuggerHeight}%` }"
      >
        <DumpsPanel :show-close="false" />
      </div>

      <!-- Resize Handle (between Debugger and Pail) -->
      <div
        v-if="showResizeHandle"
        class="h-1 theme-border-bg hover:bg-purple-400 cursor-row-resize flex-shrink-0 transition-colors relative group"
        @mousedown="startResize"
      >
        <div class="absolute inset-x-0 -top-1 -bottom-1 group-hover:bg-purple-400/20"></div>
      </div>

      <!-- Pail Panel (bottom) -->
      <div
        v-if="hasPailData"
        class="overflow-hidden flex-shrink-0"
        :style="{ height: `${pailHeight}%` }"
      >
        <LogsPanel :show-close="false" />
      </div>

      <!-- Empty state when no data -->
      <div
        v-if="!hasDebuggerData && !hasPailData"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <span>No debugger events or logs</span>
      </div>
    </div>
  </div>
</template>

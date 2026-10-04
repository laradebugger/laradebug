<script setup lang="ts">
import { computed, ref, nextTick, watch } from 'vue'
import { X, Trash2, RotateCcw, Search, Filter, AlertCircle } from 'lucide-vue-next'
import { usePailStore, type PailLogEntry } from '../../stores/pailStore'
import { useModalStack } from '../../composables/useModalStack'
import NoticeBar from '../UI/NoticeBar.vue'

const pailStore = usePailStore()
const { pushDetailModal, pushSearchModal } = useModalStack()

withDefaults(
  defineProps<{
    showClose?: boolean
  }>(),
  {
    showClose: true
  }
)

const emit = defineEmits<{
  close: []
}>()

const logs = computed(() => pailStore.logs)
const logListRef = ref<HTMLDivElement | null>(null)

// Filter state - which levels are active (empty = show all)
const activeFilters = ref<Set<PailLogEntry['level']>>(new Set())

// Get unique log levels from current logs, ordered by severity
const levelOrder: PailLogEntry['level'][] = [
  'debug',
  'info',
  'notice',
  'warning',
  'error',
  'critical',
  'alert',
  'emergency'
]

const availableLevels = computed(() => {
  const levels = new Set(logs.value.map((log) => log.level))
  return levelOrder.filter((level) => levels.has(level))
})

// Count logs per level
const levelCounts = computed(() => {
  const counts: Partial<Record<PailLogEntry['level'], number>> = {}
  for (const log of logs.value) {
    counts[log.level] = (counts[log.level] || 0) + 1
  }
  return counts
})

// Filtered logs based on active filters
const filteredLogs = computed(() => {
  if (activeFilters.value.size === 0) {
    return logs.value
  }
  return logs.value.filter((log) => activeFilters.value.has(log.level))
})

// Toggle a filter level
function toggleFilter(level: PailLogEntry['level']) {
  const newFilters = new Set(activeFilters.value)
  if (newFilters.has(level)) {
    newFilters.delete(level)
  } else {
    newFilters.add(level)
  }
  activeFilters.value = newFilters
}

// Clear all filters
function clearFilters() {
  activeFilters.value = new Set()
}

// Check if a level is active
function isFilterActive(level: PailLogEntry['level']): boolean {
  return activeFilters.value.size === 0 || activeFilters.value.has(level)
}

// Auto-scroll to bottom on new logs
watch(
  () => logs.value.length,
  () => {
    nextTick(() => {
      if (logListRef.value) {
        logListRef.value.scrollTop = logListRef.value.scrollHeight
      }
    })
  }
)

function getLevelColor(level: PailLogEntry['level']): string {
  switch (level) {
    case 'debug':
      return 'text-zinc-400'
    case 'info':
      return 'text-blue-400'
    case 'notice':
      return 'text-cyan-400'
    case 'warning':
      return 'text-yellow-400'
    case 'error':
      return 'text-red-400'
    case 'critical':
      return 'text-red-500'
    case 'alert':
      return 'text-orange-500'
    case 'emergency':
      return 'text-red-600'
    default:
      return 'text-zinc-400'
  }
}

function getLevelBgColor(level: PailLogEntry['level']): string {
  switch (level) {
    case 'debug':
      return 'bg-zinc-500/20'
    case 'info':
      return 'bg-blue-500/20'
    case 'notice':
      return 'bg-cyan-500/20'
    case 'warning':
      return 'bg-yellow-500/20'
    case 'error':
      return 'bg-red-500/20'
    case 'critical':
      return 'bg-red-600/20'
    case 'alert':
      return 'bg-orange-500/20'
    case 'emergency':
      return 'bg-red-700/20'
    default:
      return 'bg-zinc-500/20'
  }
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function handleClear() {
  pailStore.clearLogs()
}

function handleToggleClearOnRun() {
  pailStore.toggleClearOnRun()
}

function openSearchModal() {
  pushSearchModal('pail', filteredLogs.value, 'Application Logs')
}

function openDetailModal(log: PailLogEntry) {
  pushDetailModal('pail', log, `Log: ${log.level.toUpperCase()}`)
}
</script>

<template>
  <div class="flex flex-col h-full theme-bg-secondary">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border"
    >
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Logs</span>
        <!-- Search Icon -->
        <button
          class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="openSearchModal"
          :disabled="logs.length === 0"
          title="Search logs"
        >
          <Search class="w-3 h-3" />
        </button>
        <span
          v-if="logs.length > 0"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-500/20 text-blue-400"
        >
          <template v-if="activeFilters.size > 0">
            {{ filteredLogs.length }}/{{ logs.length }}
          </template>
          <template v-else>
            {{ logs.length }}
          </template>
        </span>
      </div>
      <div class="flex items-center gap-2">
        <!-- Clear on Run Toggle -->
        <button
          class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors"
          :class="
            pailStore.clearOnRun
              ? 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30'
              : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="handleToggleClearOnRun"
          title="Toggle clear logs on run"
        >
          <RotateCcw class="w-3 h-3" />
          <span>Auto-clear</span>
        </button>

        <!-- Clear Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="handleClear"
          :disabled="logs.length === 0"
          title="Clear all logs"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>

        <!-- Close Button -->
        <button
          v-if="showClose"
          class="w-6 h-6 mr-4 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="emit('close')"
          title="Close Logs panel"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <NoticeBar scope="logs" />

    <!-- Filter Bar -->
    <div
      v-if="availableLevels.length > 1"
      class="flex items-center gap-1.5 px-3 py-1.5 border-b theme-border overflow-x-auto"
    >
      <Filter class="w-3 h-3 theme-text-muted flex-shrink-0" />
      <button
        v-for="level in availableLevels"
        :key="level"
        @click="toggleFilter(level)"
        class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium transition-all flex-shrink-0"
        :class="[
          isFilterActive(level)
            ? getLevelBgColor(level) + ' ' + getLevelColor(level)
            : 'theme-bg-tertiary theme-text-muted opacity-50 hover:opacity-75'
        ]"
      >
        <span class="uppercase">{{ level }}</span>
        <span class="opacity-70">{{ levelCounts[level] }}</span>
      </button>
      <button
        v-if="activeFilters.size > 0"
        @click="clearFilters"
        class="ml-1 px-1.5 py-0.5 rounded text-[10px] theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors flex-shrink-0"
      >
        Clear
      </button>
    </div>

    <!-- Error banner (permission denied / SSH failures) -->
    <div
      v-if="pailStore.lastError"
      class="flex items-start gap-2 mx-2 mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30"
    >
      <AlertCircle class="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
      <p class="flex-1 text-xs text-amber-200 leading-relaxed break-words">
        {{ pailStore.lastError }}
      </p>
      <button
        @click="pailStore.clearError()"
        class="text-amber-400 hover:text-amber-200 flex-shrink-0 transition-colors"
        title="Dismiss"
      >
        <X class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Content -->
    <div ref="logListRef" class="flex-1 overflow-auto p-2">
      <div
        v-if="logs.length === 0"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <div class="text-center">
          <p>No logs captured</p>
          <p class="text-xs theme-text-muted mt-1 opacity-60">
            Logs will appear here when code is executed
          </p>
        </div>
      </div>

      <div
        v-else-if="filteredLogs.length === 0"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <div class="text-center">
          <p>No logs match filter</p>
          <button
            @click="clearFilters"
            class="text-xs text-blue-400 hover:text-blue-300 mt-1"
          >
            Clear filters
          </button>
        </div>
      </div>

      <div v-else class="space-y-1">
        <div
          v-for="log in filteredLogs"
          :key="log.id"
          class="flex items-start gap-2 px-2 py-1 rounded font-mono text-xs cursor-pointer hover:ring-1 hover:ring-accent/50 transition-all"
          :class="getLevelBgColor(log.level)"
          @click="openDetailModal(log)"
        >
          <!-- Timestamp -->
          <span class="theme-text-muted flex-shrink-0 tabular-nums">
            {{ formatTimestamp(log.timestamp) }}
          </span>

          <!-- Level Badge -->
          <span
            class="px-1 py-0.5 rounded text-[10px] font-semibold uppercase flex-shrink-0"
            :class="getLevelColor(log.level)"
          >
            {{ log.level }}
          </span>

          <!-- Message -->
          <span class="theme-text-primary break-words whitespace-pre-wrap flex-1">
            {{ log.message }}
          </span>
        </div>
      </div>
    </div>

    <!-- Status Bar -->
    <div
      class="flex items-center justify-between px-3 py-1 theme-bg-tertiary/50 border-t theme-border text-[10px]"
    >
      <span class="theme-text-muted">
        {{ pailStore.isRunning ? 'Listening for logs...' : 'Not running' }}
      </span>
      <span v-if="pailStore.isEnabled" class="flex items-center gap-1 text-blue-400">
        <span class="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse"></span>
        Enabled
      </span>
    </div>
  </div>
</template>

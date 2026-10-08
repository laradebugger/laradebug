<script setup lang="ts">
import { computed, ref, nextTick, watch } from 'vue'
import { Trash2, RotateCcw, Search, Filter } from 'lucide-vue-next'
import { usePailStore, type PailLogEntry } from '../../stores/pailStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import MosaicPanel from './MosaicPanel.vue'
import AskButton from '../Assistant/AskButton.vue'
import { logAttachment } from '../../assistant/context'

// Pail's live log stream; the chrome says whether pail runs, the body filters by level
const pailStore = usePailStore()
const { pushDetailModal } = useModalStack()

const emit = defineEmits<{ toggleCapture: [] }>()

const lastLine = computed(() => {
  const last = pailStore.logs[pailStore.logs.length - 1]
  return last ? `${last.level.toUpperCase()} ${last.message}` : ''
})
const emptyHint = computed(() => (pailStore.isRunning ? 'pail' : 'pail is not running'))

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
    case 'info':
    case 'notice':
      return 'theme-info'
    case 'warning':
      return 'theme-warn'
    case 'error':
    case 'critical':
    case 'alert':
    case 'emergency':
      return 'theme-err'
    default:
      return 'theme-text-secondary'
  }
}

// An active filter chip: the level's soft fill; warning text on its own fill fails AA in light,
// so that one chip reads in the primary text colour
function getLevelChipText(level: PailLogEntry['level']): string {
  return level === 'warning' ? 'theme-text-primary' : getLevelColor(level)
}

function getLevelBgColor(level: PailLogEntry['level']): string {
  switch (level) {
    case 'info':
    case 'notice':
      return 'theme-info-soft'
    case 'warning':
      return 'theme-warn-soft'
    case 'error':
    case 'critical':
    case 'alert':
    case 'emergency':
      return 'theme-err-soft'
    default:
      return 'theme-bg-tertiary'
  }
}

// The context as the boards show it after the message: `id: 1 · user: …`
function contextLine(context: Record<string, unknown>): string {
  return Object.entries(context)
    .map(([k, v]) => `${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
    .join(' · ')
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
  usePalette().open({ group: 'captures', filter: 'pail' })
}

function openDetailModal(log: PailLogEntry) {
  pushDetailModal('pail', log, `Log: ${log.level.toUpperCase()}`)
}
</script>

<template>
  <MosaicPanel
    id="logs"
    title="Logs"
    :count="activeFilters.size > 0 ? filteredLogs.length : logs.length"
    :off="!pailStore.isEnabled"
    :empty-hint="emptyHint"
    :last-line="lastLine"
    @toggle-capture="emit('toggleCapture')"
  >
    <template #extra>pail</template>
    <template #tools>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="logs.length === 0"
        title="Search logs"
        aria-label="Search logs"
        @click="openSearchModal"
      >
        <Search class="h-3 w-3" />
      </button>
      <button
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors"
        :class="
          pailStore.clearOnRun
            ? 'theme-accent theme-bg-tertiary'
            : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
        "
        title="Toggle clear logs on run"
        @click="handleToggleClearOnRun"
      >
        <RotateCcw class="h-3 w-3" />
        <span>Auto-clear</span>
      </button>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="logs.length === 0"
        title="Clear all logs"
        aria-label="Clear all logs"
        @click="handleClear"
      >
        <Trash2 class="h-3 w-3" />
      </button>
    </template>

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
            ? getLevelBgColor(level) + ' ' + getLevelChipText(level)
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

    <!-- Content -->
    <div ref="logListRef" class="flex-1 overflow-auto p-2">
      <div
        v-if="filteredLogs.length === 0"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <div class="text-center">
          <p>No logs match filter</p>
          <button @click="clearFilters" class="text-xs theme-info hover:underline mt-1">
            Clear filters
          </button>
        </div>
      </div>

      <div v-else>
        <!-- Two lines, as on the boards: the level and the message, then when it happened -->
        <div
          v-for="log in filteredLogs"
          :key="log.id"
          data-test="log-row"
          class="group cursor-pointer border-b theme-border py-[6px] pl-2.5 pr-3 font-mono text-[11px] transition-colors hover:theme-bg-hover"
          @click="openDetailModal(log)"
        >
          <div class="flex items-center gap-2">
            <AskButton :attachment="() => logAttachment(log)" class="order-last" />
            <span
              v-if="log.reporter"
              data-test="log-source"
              class="order-last flex-none rounded px-1.5 font-sans text-[10px] theme-bg-tertiary theme-text-secondary"
              >{{ log.reporter === 'laradumps' ? 'ds' : 'ray' }}</span
            >
            <span
              class="flex-shrink-0 text-[10px] font-semibold uppercase"
              :class="getLevelColor(log.level)"
            >
              {{ log.level }}
            </span>
            <span class="min-w-0 flex-1 truncate theme-text-secondary"
              >{{ log.message
              }}<span
                v-if="log.context && Object.keys(log.context).length"
                data-test="log-context"
                class="ml-2 theme-text-muted"
                >{{ contextLine(log.context) }}</span
              ></span
            >
          </div>
          <div class="mt-[3px] text-[10px] tabular-nums theme-text-muted">
            {{ formatTimestamp(log.timestamp) }}
          </div>
        </div>
      </div>
    </div>
  </MosaicPanel>
</template>

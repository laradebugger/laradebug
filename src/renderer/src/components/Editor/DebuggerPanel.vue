<script setup lang="ts">
import { computed } from 'vue'
import {
  X,
  Trash2,
  MessageSquare,
  Code,
  Table,
  AlertTriangle,
  Timer,
  Palette,
  FileText,
  Search,
  RotateCcw,
  Filter
} from 'lucide-vue-next'
import { useDebuggerStore, type DebuggerEvent } from '../../stores/debuggerStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { parseExceptionDump } from '../../utils/exceptionDump'
import NoticeBar from '../UI/NoticeBar.vue'

const debuggerStore = useDebuggerStore()
const { pushDetailModal } = useModalStack()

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

const events = computed(() => debuggerStore.filteredEvents)

function getEventIcon(type: string) {
  switch (type) {
    case 'log':
    case 'custom':
      return MessageSquare
    case 'dump':
      return Code
    case 'table':
      return Table
    case 'exception':
      return AlertTriangle
    case 'measure':
      return Timer
    case 'color':
      return Palette
    case 'caller':
    case 'trace':
      return FileText
    default:
      return MessageSquare
  }
}

function getEventColor(type: string): string {
  switch (type) {
    case 'exception':
      return 'text-red-400'
    case 'dump':
      return 'text-cyan-400'
    case 'table':
      return 'text-purple-400'
    case 'measure':
      return 'text-orange-400'
    case 'color':
      return 'text-pink-400'
    default:
      return 'text-emerald-400'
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

function formatContent(event: DebuggerEvent): string {
  const content = event.content
  if (content === null) return 'null'
  if (content === undefined) return 'undefined'
  if (typeof content === 'string') return content
  if (typeof content === 'number' || typeof content === 'boolean') return String(content)
  try {
    return JSON.stringify(content, null, 2)
  } catch {
    return String(content)
  }
}

function asException(event: DebuggerEvent) {
  return parseExceptionDump(event.content)
}

function getOriginPath(event: DebuggerEvent): string | null {
  if (!event.origin?.file) return null
  const file = event.origin.file
  const line = event.origin.line_number
  // Shorten the path to show only the last two segments
  const parts = file.split('/')
  const shortPath = parts.slice(-2).join('/')
  return line ? `${shortPath}:${line}` : shortPath
}

function handleClear() {
  debuggerStore.clearEvents()
}

function handleToggleClearOnRun() {
  debuggerStore.toggleClearOnRun()
}

function handleToggleFilter() {
  debuggerStore.toggleFilterToCurrentExecution()
}

function openSearchModal() {
  usePalette().open({ group: 'captures', filter: 'debugger' })
}

function openDetailModal(event: DebuggerEvent) {
  const title = `Debug: ${event.type}${event.label ? ` (${event.label})` : ''}`
  pushDetailModal('debugger', event, title)
}
</script>

<template>
  <div class="flex flex-col h-full theme-bg-secondary">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border"
    >
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Debugger</span>
        <!-- Search Icon -->
        <button
          class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="openSearchModal"
          :disabled="events.length === 0"
          title="Search events"
        >
          <Search class="w-3 h-3" />
        </button>
        <span
          v-if="events.length > 0"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-500/20 text-emerald-400"
        >
          {{ events.length }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <!-- Filter to Current Run Toggle -->
        <button
          class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors"
          :class="
            debuggerStore.filterToCurrentExecution
              ? 'bg-purple-500/20 text-purple-400 hover:bg-purple-500/30'
              : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="handleToggleFilter"
          :title="
            debuggerStore.filterToCurrentExecution
              ? `Showing events from current run (${events.length}/${debuggerStore.totalEventCount} total)`
              : 'Show all events (click to filter to current run)'
          "
        >
          <Filter class="w-3 h-3" />
          <span>Current run</span>
        </button>

        <!-- Clear on Run Toggle -->
        <button
          class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors"
          :class="
            debuggerStore.clearOnRun
              ? 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30'
              : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="handleToggleClearOnRun"
          title="Toggle clear events on run"
        >
          <RotateCcw class="w-3 h-3" />
          <span>Auto-clear</span>
        </button>

        <!-- Clear Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="handleClear"
          :disabled="events.length === 0"
          title="Clear all events"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>

        <!-- Close Button -->
        <button
          v-if="showClose"
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="emit('close')"
          title="Close Debugger panel"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <NoticeBar scope="dumps" />

    <!-- Content -->
    <div class="flex-1 overflow-auto p-3">
      <div
        v-if="events.length === 0"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <span>No debugger events captured</span>
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="event in events"
          :key="event.id"
          class="rounded-lg border theme-border overflow-hidden theme-bg-secondary/50 cursor-pointer hover:border-accent/50 transition-colors"
          @click="openDetailModal(event)"
        >
          <!-- Event Header -->
          <div
            class="flex items-center justify-between px-3 py-1.5 theme-bg-tertiary/50 border-b theme-border"
          >
            <div class="flex items-center gap-2">
              <component
                :is="getEventIcon(event.type)"
                class="w-3.5 h-3.5"
                :class="getEventColor(event.type)"
              />
              <span class="text-[10px] font-medium uppercase" :class="getEventColor(event.type)">
                {{ event.type }}
              </span>
              <span
                v-if="event.label"
                class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-500/20 text-amber-400"
              >
                {{ event.label }}
              </span>
            </div>
            <span class="text-[10px] theme-text-muted font-mono">
              {{ formatTimestamp(event.timestamp) }}
            </span>
          </div>

          <!-- Event Content -->
          <div v-if="asException(event)" class="text-xs p-3">
            <span class="font-semibold text-red-400">{{ asException(event)!.class }}</span>
            <span class="theme-text-primary"> — {{ asException(event)!.message }}</span>
          </div>
          <pre
            v-else
            class="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary max-h-48 overflow-auto"
            >{{ formatContent(event) }}</pre
          >

          <!-- Origin -->
          <div
            v-if="getOriginPath(event)"
            class="px-3 py-1.5 theme-bg-tertiary/30 border-t theme-border text-[10px] theme-text-muted font-mono"
          >
            {{ getOriginPath(event) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

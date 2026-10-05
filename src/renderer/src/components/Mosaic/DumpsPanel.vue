<script setup lang="ts">
import { computed } from 'vue'
import {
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
import MosaicPanel from './MosaicPanel.vue'
import AskButton from '../Assistant/AskButton.vue'
import { dumpAttachment } from '../../assistant/context'

const debuggerStore = useDebuggerStore()
const { pushDetailModal } = useModalStack()

const emit = defineEmits<{ toggleCapture: [] }>()

const events = computed(() => debuggerStore.filteredEvents)

// The Dumps panel's empty hint names the ports the servers bound
const emptyHint = computed(() =>
  debuggerStore.isListening && debuggerStore.ports.length
    ? `listening on ${debuggerStore.ports.join(' · ')}`
    : 'not listening'
)
// The last dump as one line: its label, else the first line of its content as `formatContent` renders it
const lastLine = computed(() => {
  const last = events.value[events.value.length - 1]
  if (!last) return ''
  return last.label || formatContent(last).split('\n')[0]
})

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
  <MosaicPanel
    id="dumps"
    title="Dumps"
    :count="events.length"
    :off="!debuggerStore.isListening"
    :empty-hint="emptyHint"
    :last-line="lastLine"
    @toggle-capture="emit('toggleCapture')"
  >
    <template #tools>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="events.length === 0"
        title="Search events"
        aria-label="Search events"
        @click="openSearchModal"
      >
        <Search class="h-3 w-3" />
      </button>
      <button
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors"
        :class="
          debuggerStore.filterToCurrentExecution
            ? 'theme-accent theme-bg-tertiary'
            : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
        "
        :title="
          debuggerStore.filterToCurrentExecution
            ? `Showing events from current run (${events.length}/${debuggerStore.totalEventCount} total)`
            : 'Show all events (click to filter to current run)'
        "
        @click="handleToggleFilter"
      >
        <Filter class="h-3 w-3" />
        <span>Current run</span>
      </button>
      <button
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 text-[10px] transition-colors"
        :class="
          debuggerStore.clearOnRun
            ? 'theme-accent theme-bg-tertiary'
            : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
        "
        title="Toggle clear events on run"
        @click="handleToggleClearOnRun"
      >
        <RotateCcw class="h-3 w-3" />
        <span>Auto-clear</span>
      </button>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="events.length === 0"
        title="Clear all events"
        aria-label="Clear all events"
        @click="handleClear"
      >
        <Trash2 class="h-3 w-3" />
      </button>
    </template>

    <div class="p-3">
      <div class="space-y-2">
        <div
          v-for="event in events"
          :key="event.id"
          data-test="dump-row"
          class="group rounded-lg border theme-border overflow-hidden theme-bg-secondary cursor-pointer hover:border-accent/50 transition-colors"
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
            <span class="flex items-center gap-2 text-[10px] theme-text-muted font-mono">
              {{ formatTimestamp(event.timestamp) }}
              <AskButton :attachment="() => dumpAttachment(event)" />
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
  </MosaicPanel>
</template>

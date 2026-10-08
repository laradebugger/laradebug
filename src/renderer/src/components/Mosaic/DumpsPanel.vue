<script setup lang="ts">
import { computed } from 'vue'
import { Trash2, Search, RotateCcw, Filter } from 'lucide-vue-next'
import { useDebuggerStore, type DebuggerEvent } from '../../stores/debuggerStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import { dumpPreview, previewText, type Tone } from '../../utils/dumpValue'
import MosaicPanel from './MosaicPanel.vue'
import TraceChip from './TraceChip.vue'
import AskButton from '../Assistant/AskButton.vue'
import { dumpAttachment } from '../../assistant/context'

// One line per dump (board B): rail, time, where it came from, label, the value, the source. A
// click opens it in the detail dialog; its line chip follows the line instead.
const debuggerStore = useDebuggerStore()
const mosaic = useMosaicStore()
const settings = useSettingsStore()
const { pushDetailModal } = useModalStack()

const emit = defineEmits<{ toggleCapture: [] }>()

const events = computed(() => debuggerStore.filteredEvents)
const maxItems = () => (settings.settings.valueCapture ?? DEFAULT_VALUE_CAPTURE).maxItems

// The Dumps panel's empty hint names the ports the servers bound
const emptyHint = computed(() =>
  debuggerStore.isListening && debuggerStore.ports.length
    ? `listening on ${debuggerStore.ports.join(' · ')}`
    : 'not listening'
)
// The last dump as one line: its label, else its value
const lastLine = computed(() => {
  const last = events.value[events.value.length - 1]
  if (!last) return ''
  return last.label || previewText(dumpPreview(last, maxItems()))
})

const TONE: Record<Tone, string> = {
  key: 'theme-hl-key',
  string: 'theme-hl-string',
  number: 'theme-hl-number',
  class: 'theme-hl-class',
  const: 'theme-hl-const',
  meta: 'theme-hl-meta',
  error: 'theme-err',
  text: 'theme-text-primary'
}

// ray's colours, in the theme's own
const RAIL: Record<string, string> = {
  red: 'var(--error-color)',
  orange: 'var(--warning-color)',
  green: 'var(--success-color)',
  blue: 'var(--info-color)',
  purple: 'var(--query-color)',
  gray: 'var(--text-muted)'
}
function rail(event: DebuggerEvent): string {
  if (event.type === 'exception' || event.level === 'error') return 'var(--error-color)'
  return (event.color && RAIL[event.color]) || 'var(--dump-color)'
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  if (isNaN(date.getTime())) return timestamp
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

/** A dump from elsewhere (a queue worker, a web request): its file's last two segments and line */
function where(event: DebuggerEvent): string | null {
  if (event.line !== undefined || !event.origin?.file) return null
  const short = event.origin.file.split('/').slice(-2).join('/')
  return event.origin.line_number ? `${short}:${event.origin.line_number}` : short
}

const lit = (event: DebuggerEvent) =>
  event.line !== undefined &&
  mosaic.hover !== null &&
  mosaic.hover.block === null &&
  mosaic.hover.line === event.line

function hover(event: DebuggerEvent | null) {
  mosaic.setHover(event?.line !== undefined ? { line: event.line, block: null } : null)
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
  const title = `Dump${event.label ? ` · ${event.label}` : ''}`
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

    <div>
      <div
        v-for="event in events"
        :key="event.id"
        data-test="dump-row"
        role="button"
        tabindex="0"
        class="group relative flex h-[26px] cursor-pointer items-stretch border-b theme-border hover:theme-bg-hover"
        :class="{ 'theme-bg-hover': lit(event) }"
        :data-lit="lit(event) ? 'true' : undefined"
        @click="openDetailModal(event)"
        @keydown.enter="openDetailModal(event)"
        @mouseenter="hover(event)"
        @mouseleave="hover(null)"
      >
        <span
          data-test="dump-rail"
          class="w-[2px] flex-none"
          :style="{ background: rail(event) }"
        ></span>
        <span class="flex min-w-0 flex-1 items-center gap-2 px-3 text-xs">
          <span data-test="dump-time" class="flex-none font-mono text-[10.5px] theme-text-muted">{{
            formatTimestamp(event.timestamp)
          }}</span>
          <TraceChip v-if="event.line !== undefined" :origin="{ line: event.line, block: null }" />
          <span
            v-else-if="where(event)"
            data-test="dump-where"
            class="flex-none rounded border theme-border px-1.5 font-mono text-[10px] theme-text-secondary"
            :title="event.origin?.file"
            >{{ where(event) }}</span
          >
          <span
            v-if="event.label"
            data-test="dump-label"
            class="flex-none rounded px-1.5 text-[10.5px] theme-accent theme-accent-soft"
            >{{ event.label }}</span
          >
          <span data-test="dump-value" class="min-w-0 flex-1 truncate font-mono text-[11.5px]"
            ><span
              v-for="(part, i) in dumpPreview(event, maxItems())"
              :key="i"
              :class="TONE[part.tone]"
              >{{ part.text }}</span
            ></span
          >
          <span
            data-test="dump-source"
            class="flex-none rounded px-1.5 text-[10px] theme-bg-tertiary theme-text-secondary"
            >{{ event.source === 'laradumps' ? 'ds' : 'ray' }}</span
          >
          <AskButton :attachment="() => dumpAttachment(event)" />
        </span>
      </div>
    </div>
  </MosaicPanel>
</template>

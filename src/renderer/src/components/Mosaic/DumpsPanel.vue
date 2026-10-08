<script setup lang="ts">
import { computed } from 'vue'
import { Trash2, Search, RotateCcw, Filter } from 'lucide-vue-next'
import { useDebuggerStore, type DebuggerEvent } from '../../stores/debuggerStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useSettingsStore } from '../../stores/settingsStore'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import { dumpPreview, previewText } from '../../utils/dumpValue'
import MosaicPanel from './MosaicPanel.vue'
import DumpRow from './DumpRow.vue'
import TraceChip from './TraceChip.vue'

// One line per dump (board B): rail, time, where it came from, label, the value, the source. A
// click opens it in the detail dialog; its line chip follows the line instead.
const debuggerStore = useDebuggerStore()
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
// separators are dividers between dumps, not dumps
const dumps = computed(() => events.value.filter((e) => e.type !== 'separator'))
const lastLine = computed(() => {
  const last = dumps.value[dumps.value.length - 1]
  if (!last) return ''
  if (last.type === 'pause') return last.paused ?? 'paused'
  return last.label || previewText(dumpPreview(last, maxItems()))
})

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
    :count="dumps.length"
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
      <template v-for="event in events" :key="event.seq ?? event.id">
        <!-- ray()->separator() / ->newScreen('name') -->
        <div
          v-if="event.type === 'separator'"
          data-test="dump-divider"
          class="flex h-[18px] items-center gap-2 border-b theme-border px-3 text-[10px] uppercase tracking-[.1em] theme-text-muted"
        >
          <span class="h-px flex-1 theme-bg-tertiary"></span
          ><span v-if="event.content">{{ event.content }}</span
          ><span v-if="event.content" class="h-px flex-1 theme-bg-tertiary"></span>
        </div>
        <!-- ray()->pause(): the script waits for an answer -->
        <div
          v-else-if="event.type === 'pause'"
          data-test="dump-pause"
          class="flex h-[26px] items-center gap-2 border-b theme-border pr-3 text-xs"
        >
          <span class="h-full w-[2px] flex-none theme-warn-bg"></span>
          <TraceChip v-if="event.line !== undefined" :origin="{ line: event.line, block: null }" />
          <template v-if="event.paused">
            <span class="theme-text-muted">{{ event.paused }}</span>
          </template>
          <template v-else>
            <span class="theme-text-primary">paused</span>
            <span class="flex-1"></span>
            <button
              type="button"
              data-test="pause-continue"
              class="rounded px-2 py-0.5 text-[11px] theme-accent-soft theme-text-primary hover:underline"
              @click="debuggerStore.releaseLock(event, false)"
            >
              Continue
            </button>
            <button
              type="button"
              data-test="pause-stop"
              class="rounded border theme-err-line px-2 py-0.5 text-[11px] theme-err hover:theme-err-soft"
              @click="debuggerStore.releaseLock(event, true)"
            >
              Stop
            </button>
          </template>
        </div>
        <DumpRow v-else :event="event" :max-items="maxItems()" @open="openDetailModal" />
      </template>
    </div>
  </MosaicPanel>
</template>

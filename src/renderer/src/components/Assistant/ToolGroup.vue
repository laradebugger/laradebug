<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import {
  ChevronDown,
  ChevronRight,
  FileSearch,
  FileCode,
  Terminal,
  Wrench,
  Check,
  Loader2,
  ArrowUpRight
} from 'lucide-vue-next'
import type { ToolActivityRow, RunRecord } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { groupSummary, rowView, type RowView, type ToolClass } from '../../assistant/toolGroup'

// The record of what a turn did: one line folded, one row per call open. Live while the turn
// runs (the clock ticks), a plain record after.
const props = defineProps<{
  rows: ToolActivityRow[]
  open: boolean
  live: boolean
  runs: RunRecord[]
  ledgerRunId: string | null
}>()
const emit = defineEmits<{ toggle: [] }>()

const projectStore = useProjectStore()
const fileStore = useFileStore()
const mosaic = useMosaicStore()

// The summary's duration counts up while a call is running
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
watch(
  () => props.live && props.rows.some((r) => r.status === 'calling'),
  (running) => {
    if (running && !ticker) ticker = setInterval(() => (now.value = Date.now()), 1000)
    else if (!running && ticker) {
      clearInterval(ticker)
      ticker = null
    }
    now.value = Date.now()
  },
  { immediate: true }
)
onUnmounted(() => {
  if (ticker) clearInterval(ticker)
})

const summary = computed(() => groupSummary(props.rows, now.value))
const views = computed<RowView[]>(() => {
  const ctx = {
    projectRoot: projectStore.activeProject?.path ?? '',
    runs: props.runs,
    ledgerRunId: props.ledgerRunId
  }
  return props.rows.map((r) => rowView(r, ctx))
})

const ICONS: Record<ToolClass, typeof FileSearch> = {
  read: FileSearch,
  edit: FileCode,
  run: Terminal,
  other: Wrench
}

function openTarget(view: RowView): void {
  if (!view.open) return
  if (view.open.kind === 'file') void fileStore.openFile(view.open.path)
  else mosaic.follow({ kind: 'block', index: view.open.index })
}
</script>

<template>
  <div data-test="tool-group" class="text-[11px]">
    <button
      data-test="group-toggle"
      type="button"
      class="flex h-6 w-full items-center gap-1.5 rounded px-1 text-left theme-text-muted hover:theme-text-secondary"
      :aria-expanded="open"
      @click="emit('toggle')"
    >
      <component :is="open ? ChevronDown : ChevronRight" class="h-3 w-3 flex-none" />
      <span class="min-w-0 truncate">{{ summary }}</span>
    </button>
    <div v-if="open" class="flex flex-col gap-0.5 pb-1 pl-5 pr-1">
      <div
        v-for="(view, i) in views"
        :key="rows[i].toolCallId"
        data-test="group-row"
        class="flex h-5 items-center gap-2 font-mono"
      >
        <component :is="ICONS[view.cls]" class="h-3 w-3 flex-none theme-text-muted" />
        <span class="min-w-0 truncate theme-text-secondary">{{ view.label }}</span>
        <span
          v-if="view.detail"
          class="max-w-[55%] flex-none truncate"
          :class="{
            'theme-text-muted':
              view.state === 'ok' || view.state === 'calling' || view.state === 'cancelled',
            'text-warning': view.state === 'denied' || view.state === 'blocked',
            'text-error': view.state === 'error'
          }"
          >{{ view.detail }}</span
        >
        <button
          v-if="view.open"
          data-test="row-open"
          type="button"
          class="flex h-4 flex-none items-center gap-0.5 rounded px-1 theme-accent hover:brightness-125"
          :title="view.open.kind === 'file' ? 'Open the file' : 'Show the result in the ledger'"
          @click="openTarget(view)"
        >
          <template v-if="view.open.kind === 'file'">Open</template>
          <ArrowUpRight class="h-3 w-3" />
        </button>
        <span class="ml-auto flex-none">
          <Loader2
            v-if="view.state === 'calling'"
            data-test="row-calling"
            class="h-3 w-3 animate-spin theme-text-muted"
          />
          <Check v-else-if="view.state === 'ok'" class="h-3 w-3 text-success" />
        </span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { ExecutionResult, StackPanelId } from '@shared/types'
import { STACK_PANEL_IDS } from '@shared/types'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import OutputPanel from '../Editor/OutputPanel.vue'
import QueriesPanel from './QueriesPanel.vue'
import RequestsPanel from './RequestsPanel.vue'
import LogsPanel from './LogsPanel.vue'
import DumpsPanel from './DumpsPanel.vue'
import { PANEL_HEADER_PX } from '../../utils/panelHeader'
import { mergeQueries } from '../../utils/dumpCaptures'
import { useDebuggerStore } from '../../stores/debuggerStore'

// Places and sizes the five capture panels; each panel decides what it shows
defineProps<{ result: ExecutionResult | null; isExecuting: boolean; startedAt: number | null }>()
const emit = defineEmits<{ cancel: []; toggleDebugger: []; togglePail: [] }>()

const ONE_COLUMN_BELOW = 560
const MIN_OUTPUT_PX = 280
const MIN_STACK_PX = 240
const STRIP_PX = PANEL_HEADER_PX // a collapsed panel is its header

const mosaic = useMosaicStore()
const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const debuggerStore = useDebuggerStore()
const projectId = computed(() => projectStore.activeProjectId ?? '')
const layout = computed(() => mosaic.layout(projectId.value))

const rootRef = ref<HTMLDivElement | null>(null)
const stackRef = ref<HTMLDivElement | null>(null)
const width = ref(0)
let observer: ResizeObserver | null = null
onMounted(() => {
  observer = new ResizeObserver((entries) => {
    width.value = entries[0]?.contentRect.width ?? 0
  })
  if (rootRef.value) observer.observe(rootRef.value)
})
onBeforeUnmount(() => observer?.disconnect())

const columns = computed(() => (mosaic.expanded || width.value < ONE_COLUMN_BELOW ? 1 : 2))

// The capture column waits for its first row (Preferences → Capture) and then stays until a
// clear-all or a project switch. It is hidden, never unmounted: its panels report the rows.
const settingsStore = useSettingsStore()
const stackShown = computed(
  () =>
    settingsStore.settings.hideEmptyCaptures === false ||
    mosaic.captured ||
    (!!mosaic.expanded && mosaic.expanded !== 'output')
)
const outputStyle = computed(() => {
  if (!stackShown.value) return { width: '100%', flex: '1 1 0', minHeight: '0' } // either direction
  return columns.value === 2
    ? { width: `${effectiveSplit.value}%`, flex: 'none' }
    : cellStyle('output')
})

// The stored split, kept within both columns' pixel minimums at the width we have now
function clampSplit(pct: number, px: number): number {
  if (px <= 0) return pct
  const min = (MIN_OUTPUT_PX / px) * 100
  const max = 100 - (MIN_STACK_PX / px) * 100
  return Math.min(max, Math.max(min, pct))
}
const effectiveSplit = computed(() => clampSplit(layout.value.split, width.value))

const outputPanelRef = ref<InstanceType<typeof OutputPanel> | null>(null)
// the run's own queries, then those ray() / ds() reported that it did not capture itself
const queries = computed(() =>
  mergeQueries(sessionStore.activeSession?.sqlQueries ?? [], debuggerStore.queries)
)

// Open stack panels share the height by weight; strips take their own 28 px
function cellStyle(id: StackPanelId | 'output'): Record<string, string> {
  const state = mosaic.states[id]
  if (mosaic.expanded === id) return { flex: '1 1 0', minHeight: '0' }
  if (state !== 'open') return { flex: 'none' }
  if (id === 'output') return { flex: '2 1 0', minHeight: '0' }
  return { flex: `${layout.value.sizes[id]} 1 0`, minHeight: '0' }
}
const handleBetween = (a: StackPanelId, b: StackPanelId) =>
  !mosaic.expanded && mosaic.states[a] === 'open' && mosaic.states[b] === 'open'

// Dragging between two open stack panels moves weight in proportion to the pixels moved
let drag: { a: StackPanelId; b: StackPanelId; lastY: number; weightPerPx: number } | null = null
function startStackDrag(a: StackPanelId, b: StackPanelId, e: MouseEvent) {
  const stack = stackRef.value
  if (!stack) return
  const open = STACK_PANEL_IDS.filter((id) => mosaic.states[id] === 'open')
  const openPx =
    stack.getBoundingClientRect().height - (STACK_PANEL_IDS.length - open.length) * STRIP_PX
  const totalWeight = open.reduce((sum, id) => sum + layout.value.sizes[id], 0)
  drag = { a, b, lastY: e.clientY, weightPerPx: openPx > 0 ? totalWeight / openPx : 0 }
  document.addEventListener('mousemove', onStackDrag)
  document.addEventListener('mouseup', stopStackDrag)
  e.preventDefault()
}
function onStackDrag(e: MouseEvent) {
  if (!drag) return
  mosaic.resize(projectId.value, drag.a, drag.b, (e.clientY - drag.lastY) * drag.weightPerPx)
  drag.lastY = e.clientY
}
function stopStackDrag() {
  drag = null
  document.removeEventListener('mousemove', onStackDrag)
  document.removeEventListener('mouseup', stopStackDrag)
}

// Dragging the column handle sets the Output width, kept within both columns' pixel minimums
// (no width transition while dragging: the column follows the mouse)
const splitting = ref(false)
function startSplitDrag(e: MouseEvent) {
  splitting.value = true
  document.addEventListener('mousemove', onSplitDrag)
  document.addEventListener('mouseup', stopSplitDrag)
  e.preventDefault()
}
function onSplitDrag(e: MouseEvent) {
  if (!splitting.value || !rootRef.value) return
  const rect = rootRef.value.getBoundingClientRect()
  if (rect.width <= 0) return
  const pct = ((e.clientX - rect.left) / rect.width) * 100
  mosaic.setSplit(projectId.value, clampSplit(pct, rect.width))
}
function stopSplitDrag() {
  splitting.value = false
  document.removeEventListener('mousemove', onSplitDrag)
  document.removeEventListener('mouseup', stopSplitDrag)
}

// A trace into a panel that is a strip or collapsed makes it visible first; an off panel stays off
watch(
  () => mosaic.trace,
  (trace) => {
    if (!trace) return
    const panel =
      trace.target.kind === 'block'
        ? 'output'
        : trace.target.kind === 'line'
          ? null
          : trace.target.kind
    if (!panel || mosaic.states[panel] === 'off') return
    if (mosaic.expanded && mosaic.expanded !== panel) mosaic.restore()
    if (layout.value.collapsed[panel]) mosaic.setCollapsed(projectId.value, panel, false)
  }
)

watch(projectId, (id) => void mosaic.switchProject(id), { immediate: true })

function focusOutput() {
  outputPanelRef.value?.focus()
}
defineExpose({ focusOutput })
</script>

<template>
  <div
    ref="rootRef"
    data-test="mosaic"
    class="flex h-full min-h-0 w-full"
    :class="columns === 2 ? 'flex-row' : 'flex-col'"
    :data-columns="columns"
  >
    <div
      data-test="output-column"
      class="flex min-h-0 min-w-0 flex-col"
      :class="{ 'transition-[width] duration-150 motion-reduce:transition-none': !splitting }"
      :style="outputStyle"
    >
      <OutputPanel
        ref="outputPanelRef"
        :result="result"
        :is-executing="isExecuting"
        :started-at="startedAt"
        @cancel="emit('cancel')"
      />
    </div>
    <div
      v-if="columns === 2 && stackShown"
      data-test="split-handle"
      class="mosaic-handle group relative w-1 flex-none cursor-col-resize theme-border-bg transition-colors"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize output column"
      @mousedown="startSplitDrag"
    >
      <div
        data-test="handle-glow"
        class="mosaic-handle-glow absolute inset-y-0 -left-1 -right-1"
      ></div>
    </div>
    <div
      v-show="stackShown"
      ref="stackRef"
      data-test="stack"
      class="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <template v-for="(id, i) in STACK_PANEL_IDS" :key="id">
        <div
          v-if="i > 0 && handleBetween(STACK_PANEL_IDS[i - 1], id)"
          :data-test="`stack-handle-${STACK_PANEL_IDS[i - 1]}-${id}`"
          class="mosaic-handle group relative h-1 flex-none cursor-row-resize theme-border-bg transition-colors"
          role="separator"
          aria-orientation="horizontal"
          :aria-label="`Resize ${STACK_PANEL_IDS[i - 1]} and ${id}`"
          @mousedown="startStackDrag(STACK_PANEL_IDS[i - 1], id, $event)"
        >
          <div
            data-test="handle-glow"
            class="mosaic-handle-glow absolute inset-x-0 -top-1 -bottom-1"
          ></div>
        </div>
        <div :data-test="`cell-${id}`" class="flex min-h-0 flex-col" :style="cellStyle(id)">
          <QueriesPanel
            v-if="id === 'queries'"
            :queries="queries"
            :result="result"
            :off="!(sessionStore.activeSession?.captureSql ?? true)"
            @toggle-capture="sessionStore.toggleCaptureSql(projectId)"
          />
          <RequestsPanel v-else-if="id === 'requests'" />
          <LogsPanel v-else-if="id === 'logs'" @toggle-capture="emit('togglePail')" />
          <DumpsPanel v-else @toggle-capture="emit('toggleDebugger')" />
        </div>
      </template>
    </div>
  </div>
</template>

<style>
/* The same affordance as the Code ↔ mosaic handle: the bar takes the accent, a wider glow marks the grab area */
.mosaic-handle:hover {
  background: var(--accent-color);
}
.mosaic-handle:hover .mosaic-handle-glow {
  background: color-mix(in srgb, var(--accent-color) 20%, transparent);
}
</style>

<script lang="ts">
// The `at` of the last trace a ledger followed. Module scope (not <script setup>), so a remount after
// the Output panel was collapsed does not replay the trace that re-opened it.
let handledTraceAt = 0
</script>

<script setup lang="ts">
import { computed, reactive, ref, watch, nextTick } from 'vue'
import type { AIAttachment, ExecutionResult } from '@shared/types'
import { viewBlocks, type ViewBlock } from '../../utils/resultView'
import { resultAttachment, warningAttachment } from '../../assistant/context'
import { chipsFor, type RowChips } from '../../utils/ledger'
import { preview, previewHtml, previewText } from '../../utils/preview'
import { detectBlockFormat, highlightBlock, highlightJson } from '../../utils/highlight'
import { toJson } from '../../utils/valueTree'
import { tryParseDataOnly } from '../../utils/bodySniffer'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useModalStack } from '../../composables/useModalStack'
import LedgerRow from './LedgerRow.vue'

// The rows of the Output panel: results, warnings and printed text, in run order
const props = defineProps<{ result: ExecutionResult | null; format: 'php' | 'json' }>()

const mosaic = useMosaicStore()
const { pushDetailModal } = useModalStack()

const NO_CHIPS: RowChips = { queries: 0, queryMs: 0, requests: 0, requestMs: 0, warnings: 0 }

const rootRef = ref<HTMLDivElement | null>(null)
const blocks = computed<ViewBlock[]>(() => viewBlocks(props.result))
const rows = computed(() => blocks.value.filter((b) => b.kind === 'expression'))

// Which numbered rows are open: none when a result lands — every row starts as its preview
const openRows = reactive(new Set<number>())
const formatOverride = reactive(new Map<number, 'php' | 'json'>())
watch(
  () => props.result,
  () => {
    openRows.clear()
    formatOverride.clear()
  },
  { immediate: true }
)

const allCollapsed = computed(
  () => rows.value.length > 0 && rows.value.every((b) => !openRows.has(b.index!))
)
function toggleRow(index: number) {
  if (openRows.has(index)) openRows.delete(index)
  else openRows.add(index)
}
function toggleAll() {
  if (allCollapsed.value) for (const b of rows.value) openRows.add(b.index!)
  else openRows.clear()
}
function openRow(index: number) {
  openRows.add(index)
}

function rowFormat(block: ViewBlock): 'php' | 'json' {
  return formatOverride.get(block.index!) ?? props.format
}
function toggleFormat(block: ViewBlock) {
  formatOverride.set(block.index!, rowFormat(block) === 'json' ? 'php' : 'json')
}
function bodyHtml(block: ViewBlock): string {
  if (rowFormat(block) === 'json') {
    const data = block.value ? toJson(block.value) : tryParseDataOnly(block.text.trim())
    if (data !== null && data !== undefined) return highlightJson(JSON.stringify(data, null, 2))
  }
  return highlightBlock(block.text, detectBlockFormat(block.text))
}

// Chips and highlighted bodies are computed once per result (and per format change), never per hover:
// a hover only moves the hit set, and rows whose props did not change are not re-rendered
const chipsByRow = computed(() => {
  const map = new Map<number, RowChips>()
  if (props.result) for (const b of rows.value) map.set(b.index!, chipsFor(props.result, b.index!))
  return map
})
const htmlByRow = computed(() => {
  const map = new Map<number, string>()
  for (const b of rows.value) map.set(b.index!, bodyHtml(b))
  return map
})
const previewByRow = computed(() => {
  const map = new Map<number, string>()
  for (const b of rows.value) {
    map.set(
      b.index!,
      b.value
        ? previewHtml(preview(b.value))
        : previewHtml(previewText(b.text).map((t) => [{ text: t }]))
    )
  }
  return map
})

// What Ask attaches for a row: the numbered result with its captures, or the warning block
function attachmentFor(block: ViewBlock): (() => AIAttachment) | null {
  const result = props.result
  if (!result) return null
  if (block.kind === 'expression' && block.index !== null) {
    return () => resultAttachment(result, block.index!)
  }
  if (block.kind === 'warning') {
    // viewBlocks keys warnings `w1`, `w2`… in order
    const n = Number(block.key.slice(1))
    const raw = result.blocks.filter((b) => b.kind === 'warning')[n - 1]
    if (raw) return () => warningAttachment(result, raw)
  }
  return null
}

function openDetail(block: ViewBlock) {
  pushDetailModal(
    'output',
    {
      content: block.text,
      format: detectBlockFormat(block.text),
      expressionIndex: block.index ?? undefined,
      value: block.value
    },
    block.kind === 'expression' ? `Output #${block.index}` : 'Output'
  )
}

// A row is lit while its chips are hovered elsewhere, or for a moment after a trace lands on it
const flash = ref<number | null>(null)
const hitRow = computed(() => {
  const h = mosaic.hover
  if (h?.block != null) return h.block
  // A hover by line (from the editor): the shown result that starts on it
  if (h) return blocks.value.find((b) => b.index !== null && b.line === h.line)?.index ?? null
  return flash.value ?? null
})
let flashTimer: ReturnType<typeof setTimeout> | null = null
// Immediate, because the panel may have been collapsed (this component unmounted) when the trace was issued;
// each trace is followed once (module-level, so a remount does not replay it), and never when it is old
const TRACE_FRESH_MS = 2000
watch(
  () => mosaic.trace,
  async (trace) => {
    if (!trace || trace.target.kind !== 'block') return
    if (trace.at === handledTraceAt || Date.now() - trace.at > TRACE_FRESH_MS) return
    handledTraceAt = trace.at
    const index = trace.target.index
    openRows.add(index)
    flash.value = index
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => (flash.value = null), 1200)
    await nextTick()
    rootRef.value?.querySelector(`[data-test="row-${index}"]`)?.scrollIntoView({ block: 'nearest' })
  },
  { immediate: true }
)

function focus() {
  rootRef.value?.focus()
}

defineExpose({ focus, toggleAll, allCollapsed, openRow })
</script>

<template>
  <div ref="rootRef" class="outline-none" tabindex="-1">
    <LedgerRow
      v-for="block in blocks"
      :key="block.key"
      :block="block"
      :chips="block.index !== null ? (chipsByRow.get(block.index) ?? NO_CHIPS) : NO_CHIPS"
      :open="block.index !== null && openRows.has(block.index)"
      :format="block.index !== null ? rowFormat(block) : 'php'"
      :html="block.index !== null ? (htmlByRow.get(block.index) ?? '') : ''"
      :preview="block.index !== null ? (previewByRow.get(block.index) ?? '') : ''"
      :hit="block.index !== null && hitRow === block.index"
      :attachment="attachmentFor(block)"
      @toggle="toggleRow(block.index!)"
      @open-detail="openDetail(block)"
      @toggle-format="toggleFormat(block)"
      @follow="(kind) => mosaic.follow({ kind, line: block.line!, block: block.index })"
      @hover="
        (on) =>
          mosaic.setHover(
            on && block.index !== null ? { line: block.line ?? 0, block: block.index } : null
          )
      "
      @reveal-line="(line) => mosaic.follow({ kind: 'line', line })"
    />
  </div>
</template>

<style>
.ledger-hit {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}
</style>

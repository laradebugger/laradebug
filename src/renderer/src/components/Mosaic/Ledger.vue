<script setup lang="ts">
import { computed, reactive, ref, watch, nextTick } from 'vue'
import type { ExecutionResult } from '@shared/types'
import { viewBlocks, type ViewBlock } from '../../utils/resultView'
import { chipsFor, defaultOpen, type RowChips } from '../../utils/ledger'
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

// Which numbered rows are open; recomputed from the values when a result lands
const openRows = reactive(new Set<number>())
const formatOverride = reactive(new Map<number, 'php' | 'json'>())
watch(
  () => props.result,
  () => {
    openRows.clear()
    formatOverride.clear()
    for (const b of rows.value) if (defaultOpen(b)) openRows.add(b.index!)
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
function isHit(block: ViewBlock): boolean {
  return (
    block.index !== null && (mosaic.hover?.block === block.index || flash.value === block.index)
  )
}
let flashTimer: ReturnType<typeof setTimeout> | null = null
// Immediate, because the panel may have been collapsed (this component unmounted) when the trace was issued;
// a trace older than that is not followed on mount
const TRACE_FRESH_MS = 2000
watch(
  () => mosaic.trace,
  async (trace) => {
    if (!trace || trace.target.kind !== 'block') return
    if (Date.now() - trace.at > TRACE_FRESH_MS) return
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
      :chips="block.index !== null && result ? chipsFor(result, block.index) : NO_CHIPS"
      :open="block.index !== null && openRows.has(block.index)"
      :format="block.index !== null ? rowFormat(block) : 'php'"
      :html="block.kind === 'expression' ? bodyHtml(block) : ''"
      :hit="isHit(block)"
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
  background: color-mix(in srgb, var(--accent-color) 12%, transparent);
}
</style>

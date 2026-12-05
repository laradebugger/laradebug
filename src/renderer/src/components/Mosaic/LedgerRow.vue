<script setup lang="ts">
import { computed, ref } from 'vue'
import { Braces } from 'lucide-vue-next'
import type { ViewBlock } from '../../utils/resultView'
import type { RowChips } from '../../utils/ledger'
import { formatMs } from '../../utils/ledger'
import { summary, isRowList, toRows } from '../../utils/valueTree'
import { tableColumns, rowsToCsv, rowsToJson } from '../../utils/rowTable'
import type { AIAttachment } from '@shared/types'
import AskButton from '../Assistant/AskButton.vue'
import LedgerTable from './LedgerTable.vue'
import { ledgerRowsView } from './ledgerView'

// One row of the ledger: a numbered result (closed: label and a few preview lines; open: chips and
// the full dump), a warning, or printed text. The accent rail on the left is the row's kind.
const props = defineProps<{
  block: ViewBlock
  chips: RowChips
  open: boolean
  format: 'php' | 'json'
  html: string // the full body, already highlighted
  preview: string // the closed row's lines, already highlighted
  hit: boolean
  attachment: (() => AIAttachment) | null // what Ask hands the assistant for this row
}>()
const emit = defineEmits<{
  toggle: []
  openDetail: []
  follow: [kind: 'queries' | 'requests']
  hover: [on: boolean]
  toggleFormat: []
  revealLine: [line: number]
}>()

// The type chip names what the body holds; scalars already show their value in the preview
const typeChip = computed(() => {
  const v = props.block.value
  if (!v) return ''
  switch (v.t) {
    case 'array':
    case 'collection':
    case 'object':
    case 'model':
      return summary(v)
    case 'string':
      return v.len > 60 || v.v.includes('\n')
        ? `string · ${v.len.toLocaleString('en-US')} chars`
        : ''
    default:
      return ''
  }
})
const queriesLabel = computed(() =>
  props.chips.queries === 1 ? '1 query' : `${props.chips.queries} queries`
)
const requestsLabel = computed(() =>
  props.chips.requests === 1 ? '1 request' : `${props.chips.requests} requests`
)
const warningsLabel = computed(() =>
  props.chips.warnings === 1 ? '1 warning' : `${props.chips.warnings} warnings`
)

// A list of rows (models, or arrays/objects with the same keys) opens as a table, with a
// Table · Dump switch shared by every row; anything else opens to its dump as before
const tableable = computed(() => !!props.block.value && isRowList(props.block.value))
const showTable = computed(() => tableable.value && ledgerRowsView.value === 'table')
const rows = computed(() => (tableable.value && props.block.value ? toRows(props.block.value) : []))
const columns = computed(() => tableColumns(rows.value))
const tableMeta = computed(() => {
  const r = rows.value.length
  const c = columns.value.length
  return `${r} ${r === 1 ? 'row' : 'rows'} · ${c} ${c === 1 ? 'column' : 'columns'}`
})

const copied = ref<'csv' | 'json' | null>(null)
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copyRows(format: 'csv' | 'json'): Promise<void> {
  const text =
    format === 'csv' ? rowsToCsv(rows.value, columns.value) : rowsToJson(rows.value, columns.value)
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    return
  }
  copied.value = format
  clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = null), 1200)
}
</script>

<template>
  <!-- A PHP warning, notice or deprecation: its level and line, the message under it -->
  <div
    v-if="block.kind === 'warning'"
    data-test="warning-row"
    class="ledger-row ledger-row-warning group flex cursor-pointer gap-2 border-b theme-border py-2 pl-2 pr-2.5 font-mono text-[11.5px] leading-[18px]"
    :title="block.line ? `Go to line ${block.line}` : undefined"
    @click="block.line && emit('revealLine', block.line)"
  >
    <span class="w-[14px] flex-none text-right text-[var(--warning-color)]">!</span>
    <div class="min-w-0 flex-1">
      <div class="flex items-start gap-2">
        <div class="min-w-0 flex-1 truncate text-[var(--warning-color)]">
          {{ block.label
          }}<span v-if="block.line" class="theme-text-muted"> · line {{ block.line }}</span>
        </div>
        <AskButton v-if="attachment" :attachment="attachment" />
      </div>
      <div class="mt-0.5 whitespace-pre-wrap break-words theme-text-primary">{{ block.text }}</div>
    </div>
  </div>

  <!-- Text the code printed -->
  <div
    v-else-if="block.kind === 'output'"
    class="flex gap-2 border-b theme-border py-2 pl-2 pr-2.5 font-mono text-[11.5px] leading-[18px]"
  >
    <span class="w-[14px] flex-none"></span>
    <pre class="m-0 min-w-0 flex-1 whitespace-pre-wrap break-words theme-text-primary">{{
      block.text
    }}</pre>
  </div>

  <!-- A numbered result -->
  <div
    v-else
    :data-test="`row-${block.index}`"
    class="ledger-row group flex gap-2 border-b theme-border py-2 pl-2 pr-2.5 font-mono text-[11.5px] leading-[18px] transition-colors"
    :class="{ 'ledger-hit': hit }"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
  >
    <span class="w-[14px] flex-none text-right theme-text-muted">{{ block.index }}</span>
    <div class="min-w-0 flex-1">
      <div class="flex items-start gap-2">
        <button
          data-test="toggle"
          type="button"
          class="btn-row block min-w-0 flex-1 text-left"
          :aria-expanded="open"
          :title="open ? 'Close' : 'Open the full dump'"
          @click="emit('toggle')"
        >
          <span class="block truncate theme-text-muted">{{ block.label }}</span>
          <span
            v-if="!open"
            data-test="preview"
            class="mt-0.5 block theme-text-primary"
            v-html="preview"
          ></span>
        </button>
        <AskButton v-if="attachment" :attachment="attachment" class="mt-px" />
        <button
          v-if="open && !showTable"
          data-test="row-format"
          type="button"
          class="btn-toggle mt-px grid h-4 w-5 flex-none place-items-center rounded border theme-border"
          :title="
            format === 'json'
              ? 'Showing JSON — click for the PHP dump'
              : 'Showing the PHP dump — click for JSON'
          "
          @click="emit('toggleFormat')"
          :aria-pressed="format === 'json'"
        >
          <Braces class="h-2.5 w-2.5" />
        </button>
      </div>
      <template v-if="open">
        <div
          v-if="chips.queries || chips.requests || chips.warnings || typeChip"
          class="mt-1 flex h-[18px] items-center gap-1.5 text-[10px]"
        >
          <button
            v-if="chips.queries"
            data-test="chip-queries"
            type="button"
            class="btn-quiet rounded px-1.5 leading-4 theme-bg-tertiary"
            @click="emit('follow', 'queries')"
          >
            {{ queriesLabel }} · {{ formatMs(chips.queryMs) }}
          </button>
          <button
            v-if="chips.requests"
            data-test="chip-requests"
            type="button"
            class="btn-quiet rounded px-1.5 leading-4 theme-bg-tertiary"
            @click="emit('follow', 'requests')"
          >
            {{ requestsLabel }} · {{ formatMs(chips.requestMs) }}
          </button>
          <span
            v-if="chips.warnings"
            data-test="chip-warnings"
            class="rounded px-1.5 leading-4 theme-warn-soft theme-text-primary"
            >{{ warningsLabel }}</span
          >
          <button
            v-if="typeChip"
            data-test="chip-type"
            type="button"
            class="btn-quiet rounded px-1.5 leading-4 theme-bg-tertiary"
            title="Open in the detail view"
            @click="emit('openDetail')"
          >
            {{ typeChip }}
          </button>
        </div>
        <div
          v-if="tableable"
          data-test="rows-bar"
          class="mt-1.5 flex flex-wrap items-center gap-1.5 font-sans text-[11px]"
        >
          <div
            class="flex overflow-hidden rounded border theme-border"
            role="group"
            aria-label="Show as"
          >
            <button
              data-test="view-table"
              type="button"
              class="btn-toggle px-2 leading-5"
              :aria-pressed="showTable"
              @click="ledgerRowsView = 'table'"
            >
              Table
            </button>
            <button
              data-test="view-dump"
              type="button"
              class="btn-toggle px-2 leading-5"
              :aria-pressed="!showTable"
              @click="ledgerRowsView = 'dump'"
            >
              Dump
            </button>
          </div>
          <span data-test="rows-meta" class="theme-text-muted">{{ tableMeta }}</span>
          <span class="flex-1"></span>
          <button
            data-test="copy-csv"
            type="button"
            class="btn-secondary rounded px-2 leading-5"
            @click="copyRows('csv')"
          >
            {{ copied === 'csv' ? 'Copied' : 'Copy CSV' }}
          </button>
          <button
            data-test="copy-json"
            type="button"
            class="btn-secondary rounded px-2 leading-5"
            @click="copyRows('json')"
          >
            {{ copied === 'json' ? 'Copied' : 'Copy JSON' }}
          </button>
          <button
            data-test="open-detail"
            type="button"
            class="btn-secondary rounded px-2 leading-5"
            title="Filter, pick columns or save as CSV in the detail view"
            @click="emit('openDetail')"
          >
            Open ↗
          </button>
        </div>
        <LedgerTable v-if="showTable" :rows="rows" :columns="columns" />
        <pre
          v-else
          data-test="body"
          class="m-0 mt-1 cursor-pointer whitespace-pre-wrap break-words theme-text-primary hover:theme-bg-hover"
          title="Open in the detail view"
          @click="emit('openDetail')"
          v-html="html"
        ></pre>
      </template>
    </div>
  </div>
</template>

<style>
/* The rail names the row's kind; the preview's colours match the dump's */
.ledger-row {
  box-shadow: inset 2px 0 0 var(--accent-color);
}
.ledger-row-warning {
  box-shadow: inset 2px 0 0 var(--warning-color);
  background: color-mix(in srgb, var(--warning-color) 6%, transparent);
}
.pv-line {
  display: block;
  white-space: pre;
  overflow: hidden;
  text-overflow: ellipsis;
}
.pv-key {
  color: var(--hl-key);
}
.pv-str {
  color: var(--hl-string);
}
.pv-num {
  color: var(--hl-number);
}
.pv-kw {
  color: var(--hl-const);
}
.pv-class {
  color: var(--hl-class);
}
.pv-muted {
  color: var(--hl-meta);
}
</style>

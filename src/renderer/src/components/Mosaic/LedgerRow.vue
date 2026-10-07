<script setup lang="ts">
import { computed } from 'vue'
import { Braces } from 'lucide-vue-next'
import type { ViewBlock } from '../../utils/resultView'
import type { RowChips } from '../../utils/ledger'
import { formatMs } from '../../utils/ledger'
import { summary } from '../../utils/valueTree'
import type { AIAttachment } from '@shared/types'
import AskButton from '../Assistant/AskButton.vue'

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
          class="block min-w-0 flex-1 cursor-pointer text-left"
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
          v-if="open"
          data-test="row-format"
          type="button"
          class="mt-px grid h-4 w-5 flex-none place-items-center rounded border theme-border theme-text-muted hover:theme-text-primary"
          :class="{ 'theme-accent-bg !border-transparent': format === 'json' }"
          :style="format === 'json' ? { color: 'var(--accent-text)' } : {}"
          :title="
            format === 'json'
              ? 'Showing JSON — click for the PHP dump'
              : 'Showing the PHP dump — click for JSON'
          "
          @click="emit('toggleFormat')"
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
            class="rounded px-1.5 leading-4 theme-bg-tertiary theme-text-secondary hover:theme-text-primary"
            @click="emit('follow', 'queries')"
          >
            {{ queriesLabel }} · {{ formatMs(chips.queryMs) }}
          </button>
          <button
            v-if="chips.requests"
            data-test="chip-requests"
            type="button"
            class="rounded px-1.5 leading-4 theme-bg-tertiary theme-text-secondary hover:theme-text-primary"
            @click="emit('follow', 'requests')"
          >
            {{ requestsLabel }} · {{ formatMs(chips.requestMs) }}
          </button>
          <span
            v-if="chips.warnings"
            data-test="chip-warnings"
            class="rounded px-1.5 leading-4 text-[var(--warning-color)]"
            style="background: color-mix(in srgb, var(--warning-color) 15%, transparent)"
            >{{ warningsLabel }}</span
          >
          <button
            v-if="typeChip"
            data-test="chip-type"
            type="button"
            class="rounded px-1.5 leading-4 theme-bg-tertiary theme-text-secondary hover:theme-text-primary"
            title="Open in the detail view"
            @click="emit('openDetail')"
          >
            {{ typeChip }}
          </button>
        </div>
        <pre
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

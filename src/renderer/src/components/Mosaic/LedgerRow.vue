<script setup lang="ts">
import { computed } from 'vue'
import { ChevronDown, ChevronRight, AlertTriangle, Braces } from 'lucide-vue-next'
import type { ViewBlock } from '../../utils/resultView'
import type { RowChips } from '../../utils/ledger'
import { formatMs, inlineValue } from '../../utils/ledger'
import { summary } from '../../utils/valueTree'

// One line of the ledger: a numbered result (minimised or open), a warning, or printed text
const props = defineProps<{
  block: ViewBlock
  chips: RowChips
  open: boolean
  format: 'php' | 'json'
  html: string // the body, already highlighted
  hit: boolean
}>()
const emit = defineEmits<{
  toggle: []
  openDetail: []
  follow: [kind: 'queries' | 'requests']
  hover: [on: boolean]
  toggleFormat: []
  revealLine: [line: number]
}>()

const inline = computed(() => inlineValue(props.block))
// The type chip names what the body holds; scalars already show their value on the line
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
  <!-- A PHP warning, notice or deprecation, on one line -->
  <div
    v-if="block.kind === 'warning'"
    data-test="warning-row"
    class="flex h-[22px] cursor-pointer items-center gap-2 border-b theme-border px-3 font-mono text-[11.5px] hover:theme-bg-hover"
    :title="block.text"
    @click="block.line && emit('revealLine', block.line)"
  >
    <AlertTriangle class="h-3 w-3 flex-none text-[var(--warning-color)]" />
    <span class="flex-none text-[var(--warning-color)]"
      >{{ block.label }}<template v-if="block.line"> · line {{ block.line }}</template></span
    >
    <span class="min-w-0 flex-1 truncate theme-text-primary">{{ block.text }}</span>
  </div>

  <!-- Text the code printed -->
  <pre
    v-else-if="block.kind === 'output'"
    class="m-0 whitespace-pre-wrap break-words border-b theme-border px-3 py-1.5 font-mono text-[11.5px] leading-[18px] theme-text-primary"
    >{{ block.text }}</pre
  >

  <!-- A numbered result -->
  <div
    v-else
    :data-test="`row-${block.index}`"
    class="border-b theme-border transition-colors"
    :class="{ 'ledger-hit': hit }"
    @mouseenter="emit('hover', true)"
    @mouseleave="emit('hover', false)"
  >
    <div class="flex h-[22px] items-center gap-2 px-3 font-mono text-[11.5px]">
      <button
        data-test="toggle"
        type="button"
        class="flex min-w-0 flex-1 items-center gap-2 text-left"
        :aria-expanded="open"
        @click="emit('toggle')"
      >
        <component
          :is="open ? ChevronDown : ChevronRight"
          class="h-3 w-3 flex-none theme-text-muted"
        />
        <span
          class="flex-none rounded px-1 text-[10px] font-bold theme-accent"
          style="background: color-mix(in srgb, var(--accent-color) 20%, transparent)"
          >{{ block.index }}</span
        >
        <span class="min-w-0 truncate theme-text-secondary">{{ block.label }}</span>
        <span v-if="!open" class="ml-auto min-w-0 max-w-[50%] truncate theme-text-primary">{{
          inline
        }}</span>
      </button>
      <button
        v-if="open"
        data-test="row-format"
        type="button"
        class="grid h-4 w-5 flex-none place-items-center rounded border theme-border theme-text-muted hover:theme-text-primary"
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
      <div class="flex h-[22px] items-center gap-1.5 pl-[42px] pr-3 text-[10px]">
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
        class="m-0 cursor-pointer whitespace-pre-wrap break-words px-3 pb-2 pl-[42px] font-mono text-[11.5px] leading-[18px] theme-text-primary hover:bg-white/5"
        @click="emit('openDetail')"
        v-html="html"
      ></pre>
    </template>
  </div>
</template>

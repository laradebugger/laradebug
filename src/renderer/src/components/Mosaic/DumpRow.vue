<script setup lang="ts">
import { computed } from 'vue'
import { Check, X } from 'lucide-vue-next'
import type { DebuggerEvent } from '../../stores/debuggerStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { dumpPreview, type Tone } from '../../utils/dumpValue'
import TraceChip from './TraceChip.vue'
import AskButton from '../Assistant/AskButton.vue'
import { dumpAttachment } from '../../assistant/context'

// One dump on one line (board B). Its preview is computed once per dump and its lit state is its
// own computed, so a hover change re-renders only the rows it lights or unlights.
const props = defineProps<{ event: DebuggerEvent; maxItems: number }>()
const emit = defineEmits<{ open: [event: DebuggerEvent] }>()
const mosaic = useMosaicStore()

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
const rail = computed(() => {
  const e = props.event
  if (e.type === 'exception' || e.level === 'error') return 'var(--error-color)'
  return (e.color && RAIL[e.color]) || 'var(--dump-color)'
})

const preview = computed(() => dumpPreview(props.event, props.maxItems))

const time = computed(() => {
  const date = new Date(props.event.timestamp)
  if (isNaN(date.getTime())) return props.event.timestamp
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
})

/** A dump from elsewhere (a queue worker, a web request): its file's last two segments and line */
const where = computed(() => {
  const e = props.event
  if (e.line !== undefined || !e.origin?.file) return null
  const short = e.origin.file.split('/').slice(-2).join('/')
  return e.origin.line_number ? `${short}:${e.origin.line_number}` : short
})

const lit = computed(() => {
  const h = mosaic.hover
  return (
    props.event.line !== undefined && h !== null && h.block === null && h.line === props.event.line
  )
})

function hover(on: boolean) {
  const line = props.event.line
  mosaic.setHover(on && line !== undefined ? { line, block: null } : null)
}
</script>

<template>
  <div
    data-test="dump-row"
    role="button"
    tabindex="0"
    class="focus-ring group relative flex h-[26px] cursor-pointer items-stretch border-b theme-border hover:theme-bg-hover"
    :class="{ 'theme-bg-hover': lit }"
    :data-lit="lit ? 'true' : undefined"
    @click="emit('open', event)"
    @keydown.enter.self="emit('open', event)"
    @keydown.space.self.prevent="emit('open', event)"
    @mouseenter="hover(true)"
    @mouseleave="hover(false)"
  >
    <span data-test="dump-rail" class="w-[2px] flex-none" :style="{ background: rail }"></span>
    <span class="flex min-w-0 flex-1 items-center gap-2 px-3 text-xs">
      <span data-test="dump-time" class="flex-none font-mono text-[10.5px] theme-text-muted">{{
        time
      }}</span>
      <TraceChip v-if="event.line !== undefined" :origin="{ line: event.line, block: null }" />
      <span
        v-else-if="where"
        data-test="dump-where"
        class="flex-none rounded border theme-border px-1.5 font-mono text-[10px] theme-text-secondary"
        :title="event.origin?.file"
        >{{ where }}</span
      >
      <span
        v-if="event.label"
        data-test="dump-label"
        class="flex-none rounded px-1.5 text-[10.5px] theme-accent theme-accent-soft"
        >{{ event.label }}</span
      >
      <span
        v-if="event.check"
        data-test="dump-check"
        :data-ok="String(event.check.ok)"
        class="flex flex-none items-center gap-1 rounded px-1.5 text-[10.5px] theme-bg-tertiary theme-text-primary"
        :title="event.check.ok ? 'Passed' : 'Failed'"
        ><Check v-if="event.check.ok" class="h-3 w-3 theme-ok" /><X
          v-else
          class="h-3 w-3 theme-err"
        />{{ event.check.label }}</span
      >
      <span data-test="dump-value" class="min-w-0 flex-1 truncate font-mono text-[11.5px]"
        ><span v-for="(part, i) in preview" :key="i" :class="TONE[part.tone]">{{
          part.text
        }}</span></span
      >
      <span
        data-test="dump-source"
        class="flex-none rounded px-1.5 text-[10px] theme-bg-tertiary theme-text-secondary"
        >{{ event.source === 'laradumps' ? 'ds' : 'ray' }}</span
      >
      <AskButton :attachment="() => dumpAttachment(event)" />
    </span>
  </div>
</template>

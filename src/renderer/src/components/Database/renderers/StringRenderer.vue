<script setup lang="ts">
import { computed } from 'vue'
import { ExternalLink } from 'lucide-vue-next'
import HighlightedText from './HighlightedText.vue'

const props = defineProps<{
  value: unknown
  /** Render unbounded (focus mode) — no max-height, no card wrapper */
  focused?: boolean
  /** Force monospace rendering regardless of content */
  mono?: boolean
  /** Current filter query — matched substrings get highlighted */
  query?: string
}>()

const str = computed(() => (props.value == null ? '' : String(props.value)))

const isUrl = computed(() => /^https?:\/\/\S+$/.test(str.value.trim()))
const isUuid = computed(() =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str.value.trim())
)
const hasNewlines = computed(() => str.value.includes('\n'))
const isLong = computed(() => str.value.length > 200 || hasNewlines.value)

const useMono = computed(() => props.mono || isUuid.value || hasNewlines.value || isLong.value)

function openUrl(e: Event) {
  e.preventDefault()
  window.open(str.value.trim(), '_blank', 'noopener')
}
</script>

<template>
  <a
    v-if="isUrl"
    href="#"
    class="inline-flex items-center gap-1 theme-info hover:opacity-80 underline underline-offset-2 break-all"
    @click="openUrl"
  >
    <HighlightedText :text="str" :query="query" />
    <ExternalLink class="w-3 h-3 flex-shrink-0" />
  </a>

  <div
    v-else-if="isLong && !focused"
    class="string-card rounded border theme-border theme-bg-secondary overflow-auto max-h-[240px] p-2"
  >
    <pre
      class="text-[11px] leading-relaxed whitespace-pre-wrap break-words font-mono"
    ><HighlightedText :text="str" :query="query" /></pre>
  </div>

  <div
    v-else-if="isLong && focused"
    class="string-card rounded border theme-border theme-bg-secondary overflow-auto p-2 flex-1 min-h-0"
  >
    <pre
      class="text-[11px] leading-relaxed whitespace-pre-wrap break-words font-mono h-full"
    ><HighlightedText :text="str" :query="query" /></pre>
  </div>

  <span v-else :class="[useMono ? 'font-mono' : '', 'break-words whitespace-pre-wrap']">
    <HighlightedText :text="str" :query="query" />
  </span>
</template>

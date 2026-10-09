<script setup lang="ts">
import { computed } from 'vue'
import type { RunOrigin } from '@shared/types'
import { useMosaicStore } from '../../stores/mosaicStore'

// Where a query, request or warning came from: a numbered result, or a line of the code
const props = defineProps<{ origin?: RunOrigin }>()
const mosaic = useMosaicStore()

const label = computed(() =>
  !props.origin
    ? ''
    : props.origin.block !== null
      ? `#${props.origin.block}`
      : `line ${props.origin.line}`
)
const hit = computed(() => {
  const h = mosaic.hover
  const o = props.origin
  if (!h || !o) return false
  return o.block !== null ? h.block === o.block : h.block === null && h.line === o.line
})

function follow() {
  if (!props.origin) return
  if (props.origin.block !== null) mosaic.follow({ kind: 'block', index: props.origin.block })
  else mosaic.follow({ kind: 'line', line: props.origin.line })
}
</script>

<template>
  <button
    v-if="origin"
    data-test="trace-chip"
    type="button"
    data-btn-exempt="the accent-tinted trace chip, drawn by its scoped CSS"
    class="focus-ring trace-chip inline-flex h-[18px] flex-none items-center rounded px-1.5 font-sans text-[10px] theme-accent hover:brightness-125"
    :class="{ 'trace-hit': hit }"
    :title="origin.block !== null ? `Result #${origin.block}` : `Line ${origin.line} of the code`"
    @click.stop="follow"
    @mouseenter="mosaic.setHover(origin)"
    @mouseleave="mosaic.setHover(null)"
  >
    {{ label }}
  </button>
</template>

<style>
.trace-chip {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}
.trace-hit {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  color: var(--accent-color);
}
</style>

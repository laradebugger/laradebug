<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Check } from 'lucide-vue-next'

const props = defineProps<{
  value: unknown
}>()

function estimateBytes(v: unknown): number {
  if (v === null || v === undefined) return 0
  if (typeof v === 'string') return v.length
  if (v instanceof Uint8Array) return v.byteLength
  try {
    return JSON.stringify(v).length
  } catch {
    return 0
  }
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(2)} MB`
}

const sizeLabel = computed(() => formatBytes(estimateBytes(props.value)))

const copied = ref(false)

async function copyAsHex() {
  const s = typeof props.value === 'string' ? props.value : ''
  let hex = ''
  for (let i = 0; i < s.length; i++) {
    hex += s.charCodeAt(i).toString(16).padStart(2, '0')
  }
  try {
    await navigator.clipboard.writeText(hex)
    copied.value = true
    setTimeout(() => (copied.value = false), 1200)
  } catch {
    // no-op
  }
}
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <span class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-mono theme-text-muted bg-zinc-500/10 border border-zinc-500/20">
      {{ sizeLabel }} binary
    </span>
    <button
      class="p-1 rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
      title="Copy as hex"
      @click="copyAsHex"
    >
      <Check v-if="copied" class="w-3 h-3 text-green-400" />
      <Copy v-else class="w-3 h-3" />
    </button>
  </span>
</template>

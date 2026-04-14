<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  value: unknown
}>()

const isTrue = computed(() => {
  const v = props.value
  if (v === true || v === 1 || v === '1') return true
  if (v === false || v === 0 || v === '0') return false
  if (typeof v === 'string') return v.toLowerCase() === 'true'
  return Boolean(v)
})
</script>

<template>
  <span
    class="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-medium border"
    :class="
      isTrue
        ? 'text-green-400 bg-green-500/10 border-green-500/30'
        : 'text-red-400 bg-red-500/10 border-red-500/30'
    "
  >
    <span class="w-1.5 h-1.5 rounded-full mr-1.5" :class="isTrue ? 'bg-green-400' : 'bg-red-400'" />
    {{ isTrue ? 'true' : 'false' }}
  </span>
</template>

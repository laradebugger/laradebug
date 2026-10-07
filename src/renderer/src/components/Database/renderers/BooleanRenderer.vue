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
        ? 'theme-text-primary theme-ok-soft theme-ok-line'
        : 'theme-err theme-err-soft theme-err-line'
    "
  >
    <span
      class="w-1.5 h-1.5 rounded-full mr-1.5"
      :class="isTrue ? 'theme-ok-bg' : 'theme-err-bg'"
    />
    {{ isTrue ? 'true' : 'false' }}
  </span>
</template>

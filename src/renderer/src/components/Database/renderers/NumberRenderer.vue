<script setup lang="ts">
import { computed } from 'vue'
import type { ParsedColumnType } from '@shared/types'
import HighlightedText from './HighlightedText.vue'

const props = defineProps<{
  value: unknown
  parsedType?: ParsedColumnType
  query?: string
}>()

const formatted = computed(() => {
  const v = props.value
  if (v === null || v === undefined || v === '') return ''
  const num = typeof v === 'number' ? v : Number(v)
  if (Number.isNaN(num)) return String(v)
  if (props.parsedType?.category === 'decimal' && typeof props.parsedType.scale === 'number') {
    return num.toFixed(props.parsedType.scale)
  }
  return String(num)
})
</script>

<template>
  <span class="font-mono theme-hl-number tabular-nums">
    <HighlightedText :text="formatted" :query="query" />
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { format, formatDistanceToNow, isValid, parseISO } from 'date-fns'
import HighlightedText from './HighlightedText.vue'

const props = defineProps<{
  value: unknown
  kind?: 'date' | 'datetime' | 'time'
  query?: string
}>()

const parsed = computed<Date | null>(() => {
  if (props.value === null || props.value === undefined || props.value === '') return null
  if (props.value instanceof Date) return isValid(props.value) ? props.value : null
  const str = String(props.value)
  const asIso = parseISO(str)
  if (isValid(asIso)) return asIso
  const asDate = new Date(str)
  return isValid(asDate) ? asDate : null
})

const primary = computed(() => {
  if (!parsed.value) return String(props.value ?? '')
  if (props.kind === 'date') return format(parsed.value, 'yyyy-MM-dd')
  if (props.kind === 'time') return format(parsed.value, 'HH:mm:ss')
  return format(parsed.value, 'yyyy-MM-dd HH:mm:ss')
})

const relative = computed(() => {
  if (!parsed.value || props.kind === 'time') return ''
  try {
    return formatDistanceToNow(parsed.value, { addSuffix: true })
  } catch {
    return ''
  }
})
</script>

<template>
  <span class="inline-flex items-baseline gap-2">
    <span class="font-mono text-amber-200">
      <HighlightedText :text="primary" :query="query" />
    </span>
    <span v-if="relative" class="text-[10px] theme-text-muted">{{ relative }}</span>
  </span>
</template>

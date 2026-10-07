<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

// A number saved on blur or Enter only, so typing 1000 never saves 1 on the way
const props = defineProps<{
  modelValue: number
  min: number
  max: number
  label: string
  unit?: string
  step?: number
}>()
const emit = defineEmits<{ commit: [value: number] }>()

const text = ref(String(props.modelValue))
const error = ref<string | null>(null)
watch(
  () => props.modelValue,
  (v) => {
    text.value = String(v)
    error.value = null
  }
)

function commit(): void {
  const raw = String(text.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n) || n < props.min || n > props.max) {
    error.value = `Between ${props.min} and ${props.max}`
    return
  }
  error.value = null
  if (n !== props.modelValue) emit('commit', n)
}
// The dialog can close (⎋) under a field being edited; a valid change still counts
onBeforeUnmount(() => {
  if (String(text.value ?? '').trim() !== String(props.modelValue)) commit()
})
function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    commit()
  }
}
</script>

<template>
  <span class="inline-flex flex-col items-end">
    <span class="inline-flex items-center gap-1">
      <input
        v-model="text"
        type="number"
        :aria-label="label"
        :min="min"
        :max="max"
        :step="step ?? 1"
        class="h-[26px] w-20 rounded-[5px] border theme-edge px-2 text-right font-mono text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
        :class="{ 'border-[var(--error-color)]': error }"
        @blur="commit"
        @keydown="onKeydown"
      />
      <span v-if="unit" class="text-[11px] theme-text-muted">{{ unit }}</span>
    </span>
    <span v-if="error" data-test="pref-error" class="mt-0.5 text-[11px] text-error">{{
      error
    }}</span>
  </span>
</template>

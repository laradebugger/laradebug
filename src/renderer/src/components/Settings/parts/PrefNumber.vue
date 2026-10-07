<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { prefSaveFailures, RECENT_COMMIT_MS } from '../pages/usePrefSave'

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

// A save that failed: this field reads the stored value again, if it was the one that just committed
let committedAt = 0
const focused = ref(false)
watch(prefSaveFailures, () => {
  if (focused.value || Date.now() - committedAt > RECENT_COMMIT_MS) return
  text.value = String(props.modelValue)
  error.value = null
})
function commit(): void {
  const raw = String(text.value ?? '').trim()
  const n = Number(raw)
  if (raw === '' || !Number.isFinite(n) || n < props.min || n > props.max) {
    error.value = `Between ${props.min} and ${props.max}`
    return
  }
  error.value = null
  if (n !== props.modelValue) {
    committedAt = Date.now()
    emit('commit', n)
  }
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
        class="h-[26px] w-20 rounded-[5px] border px-2 text-right font-mono text-xs theme-bg-primary theme-text-primary"
        :class="error ? 'border-[var(--error-color)]' : 'theme-edge focus:theme-edge-focus'"
        @focus="focused = true"
        @blur="((focused = false), commit())"
        @keydown="onKeydown"
      />
      <span v-if="unit" class="text-[11px] theme-text-muted">{{ unit }}</span>
    </span>
    <span v-if="error" data-test="pref-error" class="mt-0.5 text-[11px] text-error">{{
      error
    }}</span>
  </span>
</template>

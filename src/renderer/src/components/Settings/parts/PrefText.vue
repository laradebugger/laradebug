<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { prefSaveFailures, RECENT_COMMIT_MS } from '../pages/usePrefSave'

// Text saved on blur or Enter, or when the dialog closes while it is being edited; a secret is a
// password field, so focusing it never shows the stored key
const props = defineProps<{
  modelValue: string
  label: string
  placeholder?: string
  secret?: boolean
  mono?: boolean
  wide?: boolean
  validate?: (value: string) => string | null
}>()
const emit = defineEmits<{ commit: [value: string] }>()

const text = ref(props.modelValue)
const focused = ref(false)
const error = ref<string | null>(null)
watch(
  () => props.modelValue,
  (v) => {
    if (!focused.value) text.value = v
  }
)
// A save that failed: this field reads the stored value again, if it was the one that just committed
let committedAt = 0
watch(prefSaveFailures, () => {
  if (focused.value || Date.now() - committedAt > RECENT_COMMIT_MS) return
  text.value = props.modelValue
  error.value = null
})
function commit(): void {
  if (text.value === props.modelValue) {
    error.value = null
    return
  }
  const why = props.validate?.(text.value) ?? null
  error.value = why
  if (why) return
  committedAt = Date.now()
  emit('commit', text.value)
}
onBeforeUnmount(() => {
  if (text.value !== props.modelValue) commit()
})
function onBlur(): void {
  focused.value = false
  commit()
}
function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    commit()
  }
}
</script>

<template>
  <span class="inline-flex flex-col items-end">
    <input
      :value="text"
      :type="secret ? 'password' : 'text'"
      :aria-label="label"
      :placeholder="placeholder"
      spellcheck="false"
      autocomplete="off"
      class="h-[26px] rounded-[5px] border px-2 text-xs theme-bg-primary theme-text-primary"
      :class="[
        mono || secret ? 'font-mono' : '',
        wide ? 'w-72' : 'w-48',
        error ? 'border-[var(--error-color)]' : 'theme-edge focus:theme-edge-focus'
      ]"
      @focus="focused = true"
      @input="text = ($event.target as HTMLInputElement).value"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <span v-if="error" data-test="pref-error" class="mt-0.5 text-[11px] text-error">{{
      error
    }}</span>
  </span>
</template>

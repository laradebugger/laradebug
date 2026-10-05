<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// Text saved on blur or Enter; a secret shows its last 3 characters when not being edited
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
const shown = computed(() =>
  props.secret && !focused.value && text.value ? `••••${text.value.slice(-3)}` : text.value
)

function commit(): void {
  const why = props.validate?.(text.value) ?? null
  error.value = why
  if (why) return
  if (text.value !== props.modelValue) emit('commit', text.value)
}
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
      :value="shown"
      type="text"
      :aria-label="label"
      :placeholder="placeholder"
      spellcheck="false"
      autocomplete="off"
      class="h-[26px] rounded-[5px] border theme-border px-2 text-xs theme-bg-primary theme-text-primary"
      :class="[
        mono || secret ? 'font-mono' : '',
        wide ? 'w-72' : 'w-48',
        error ? 'border-[var(--error-color)]' : ''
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

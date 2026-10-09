<script setup lang="ts">
// A switch: saves on click (the parent writes it through)
const props = defineProps<{ modelValue: boolean; label: string; disabled?: boolean }>()
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()
</script>

<template>
  <button
    type="button"
    :aria-label="label"
    :aria-pressed="modelValue ? 'true' : 'false'"
    :disabled="disabled"
    data-btn-exempt="a switch: its track and knob draw it"
    class="focus-ring relative h-[18px] w-[30px] flex-none rounded-full transition-colors disabled:opacity-40"
    :class="modelValue ? 'theme-accent-bg' : 'theme-bg-tertiary'"
    @click="emit('update:modelValue', !props.modelValue)"
  >
    <span
      class="absolute top-[2px] h-[14px] w-[14px] rounded-full transition-all"
      :class="
        modelValue ? 'left-[14px] theme-accent-text-bg' : 'left-[2px] bg-[var(--text-secondary)]'
      "
    />
  </button>
</template>

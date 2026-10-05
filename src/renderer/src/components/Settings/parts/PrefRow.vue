<script setup lang="ts">
// One setting: its title and what it does on the left, its control on the right
defineProps<{
  title: string
  description?: string
  error?: string | null
  highlight?: boolean
  prefKey?: string
}>()
</script>

<template>
  <div
    class="pref-row border-b border-[color-mix(in_srgb,var(--border-color)_60%,transparent)] py-2 transition-colors"
    :class="{ 'pref-highlight': highlight }"
    :data-pref="prefKey"
  >
    <div class="flex items-center gap-4">
      <div class="min-w-0 flex-1">
        <div class="text-[12.5px] theme-text-primary">{{ title }}</div>
        <div v-if="description" class="mt-0.5 text-[11px] theme-text-muted">{{ description }}</div>
      </div>
      <div class="flex flex-none items-center gap-1.5"><slot /></div>
    </div>
    <slot name="below" />
    <p v-if="error" data-test="pref-error" class="m-0 mt-1 text-right text-[11px] text-error">
      {{ error }}
    </p>
  </div>
</template>

<style scoped>
.pref-highlight {
  background: color-mix(in srgb, var(--accent-color) 12%, transparent);
}
</style>

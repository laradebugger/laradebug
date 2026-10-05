<script setup lang="ts">
import { computed } from 'vue'
import { useEnvironment } from '../../composables/useEnvironment'

// The active project's environment in one word; production in red, with why on hover
const env = useEnvironment()
const title = computed(() =>
  env.value?.production
    ? `Production: ${env.value.reasons.join('; ')}. The assistant does not change data here unless the project allows it.`
    : `Environment: ${env.value?.name}`
)
</script>

<template>
  <span
    v-if="env"
    data-test="env-badge"
    class="flex-none rounded px-1.5 font-mono text-[10px] uppercase tracking-[.06em]"
    :class="env.production ? 'env-production' : 'theme-text-muted'"
    :title="title"
    >{{ env.name }}</span
  >
</template>

<style scoped>
.env-production {
  background: color-mix(in srgb, var(--error-color) 15%, transparent);
  color: var(--error-color);
}
</style>

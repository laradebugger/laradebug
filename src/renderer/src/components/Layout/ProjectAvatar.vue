<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// A project's own favicon, or its initial on the chip surface; the selected one takes the accent
const props = defineProps<{ name: string; src?: string | null; size: number; active?: boolean }>()

const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false)
)
const initial = computed(() => (props.name.trim()[0] ?? '?').toUpperCase())
</script>

<template>
  <span
    class="inline-flex flex-none items-center justify-center overflow-hidden rounded-md"
    :style="{ width: `${size}px`, height: `${size}px` }"
  >
    <img
      v-if="src && !failed"
      data-test="avatar-img"
      :src="src"
      alt=""
      class="h-full w-full object-contain"
      @error="failed = true"
    />
    <span
      v-else
      data-test="avatar-initial"
      class="flex h-full w-full items-center justify-center font-mono font-semibold leading-none"
      :class="active ? 'theme-accent-bg' : 'theme-bg-tertiary theme-text-secondary'"
      :style="{
        fontSize: `${Math.round(size * 0.45)}px`,
        color: active ? 'var(--accent-text)' : undefined
      }"
    >
      {{ initial }}
    </span>
  </span>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

// A project's own favicon, or its initial on a tint that stays the same for that name
const props = defineProps<{ name: string; src?: string | null; size: number }>()

const failed = ref(false)
watch(
  () => props.src,
  () => (failed.value = false)
)
const initial = computed(() => (props.name.trim()[0] ?? '?').toUpperCase())
const hue = computed(() => {
  let h = 0
  for (const c of props.name) h = (h * 31 + c.charCodeAt(0)) % 360
  return h
})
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
      class="flex h-full w-full items-center justify-center font-mono font-semibold theme-text-primary"
      :style="{
        background: `hsl(${hue} 45% 50% / 0.22)`,
        fontSize: `${Math.round(size * 0.45)}px`
      }"
    >
      {{ initial }}
    </span>
  </span>
</template>

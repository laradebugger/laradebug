<script setup lang="ts">
import { computed } from 'vue'
import StackFrames from './StackFrames.vue'
import { firstAppFrame, type NormalizedException } from '../../utils/exceptionDump'

const props = defineProps<{
  exception: NormalizedException
  level?: 'error' | 'warning' | null
}>()

const origin = computed(() => firstAppFrame(props.exception))

const accent = computed(() =>
  props.level === 'warning' ? 'theme-warn' : 'theme-err'
)

function shortPath(file: string): string {
  return file.split('/').slice(-2).join('/')
}
</script>

<template>
  <div class="font-mono text-xs theme-text-primary">
    <!-- Header -->
    <div class="flex items-start gap-2 mb-2">
      <span class="font-semibold" :class="accent">{{ exception.class }}</span>
    </div>
    <p class="theme-text-primary mb-2 whitespace-pre-wrap break-words">{{ exception.message }}</p>

    <!-- Origin (first app frame) -->
    <div v-if="origin" class="mb-3 text-[11px] theme-text-muted">
      thrown at
      <span class="theme-text-secondary">{{ shortPath(origin.file) }}:{{ origin.line }}</span>
    </div>

    <StackFrames :frames="exception.frames" />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import { firstAppFrame, type NormalizedException } from '../../utils/exceptionDump'

const props = defineProps<{
  exception: NormalizedException
  level?: 'error' | 'warning' | null
}>()

const showVendor = ref(false)

const origin = computed(() => firstAppFrame(props.exception))
const vendorCount = computed(() => props.exception.frames.filter((f) => f.isVendor).length)

// Render order: app frames stay visible; vendor frames are gated behind the toggle.
const visibleFrames = computed(() =>
  props.exception.frames.filter((f) => !f.isVendor || showVendor.value)
)

const accent = computed(() =>
  props.level === 'warning' ? 'text-orange-400' : 'text-red-400'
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

    <!-- Stack -->
    <div class="space-y-1">
      <div
        v-for="(frame, i) in visibleFrames"
        :key="i"
        class="rounded border theme-border px-2 py-1"
        :class="frame.isVendor ? 'opacity-60' : 'theme-bg-primary'"
      >
        <div class="flex items-baseline gap-2">
          <span class="theme-text-secondary truncate">{{ shortPath(frame.file) }}:{{ frame.line }}</span>
        </div>
        <div v-if="frame.call" class="theme-text-muted truncate">{{ frame.call }}</div>
        <pre
          v-if="!frame.isVendor && frame.snippet?.length"
          class="mt-1 theme-text-secondary whitespace-pre-wrap break-words"
        >{{ frame.snippet.join('\n') }}</pre>
      </div>
    </div>

    <!-- Vendor toggle -->
    <button
      v-if="vendorCount > 0"
      class="mt-2 flex items-center gap-1 text-[11px] theme-text-muted hover:theme-text-primary transition-colors"
      @click="showVendor = !showVendor"
    >
      <ChevronRight class="w-3 h-3 transition-transform" :class="{ 'rotate-90': showVendor }" />
      {{ showVendor ? 'Hide' : 'Show' }} {{ vendorCount }} vendor frame{{ vendorCount === 1 ? '' : 's' }}
    </button>
  </div>
</template>

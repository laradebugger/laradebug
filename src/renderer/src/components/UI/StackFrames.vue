<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronRight } from 'lucide-vue-next'
import type { ExceptionFrame } from '@shared/types'

// A stack: app frames shown, vendor frames behind a toggle (an exception's, ray()->trace())
const props = defineProps<{ frames: ExceptionFrame[] }>()

// with no app frame to show, folding the vendor ones would leave nothing
const showVendor = ref(props.frames.every((f) => f.isVendor))
const vendorCount = computed(() => props.frames.filter((f) => f.isVendor).length)
const visibleFrames = computed(() => props.frames.filter((f) => !f.isVendor || showVendor.value))

function shortPath(file: string): string {
  return file.split('/').slice(-2).join('/')
}
</script>

<template>
  <div>
    <div class="space-y-1">
      <div
        v-for="(frame, i) in visibleFrames"
        :key="i"
        data-test="stack-frame"
        class="rounded border theme-border px-2 py-1"
        :class="frame.isVendor ? 'opacity-60' : 'theme-bg-primary'"
      >
        <div class="flex items-baseline gap-2">
          <span class="theme-text-secondary truncate">{{
            frame.isUser ? `line ${frame.line}` : `${shortPath(frame.file)}:${frame.line}`
          }}</span>
        </div>
        <div v-if="frame.call" class="theme-text-muted truncate">{{ frame.call }}</div>
        <pre
          v-if="!frame.isVendor && frame.snippet?.length"
          class="mt-1 theme-text-secondary whitespace-pre-wrap break-words"
          >{{ frame.snippet.join('\n') }}</pre
        >
      </div>
    </div>

    <button
      v-if="vendorCount > 0"
      class="mt-2 flex items-center gap-1 text-[11px] theme-text-muted hover:theme-text-primary transition-colors"
      @click="showVendor = !showVendor"
    >
      <ChevronRight class="w-3 h-3 transition-transform" :class="{ 'rotate-90': showVendor }" />
      {{ showVendor ? 'Hide' : 'Show' }} {{ vendorCount }} vendor frame{{
        vendorCount === 1 ? '' : 's'
      }}
    </button>
  </div>
</template>

<script setup lang="ts">
import type { Hunk } from '../../utils/diff'

// A unified diff as the cards show it: hunk headers, `+` and `−` lines in the theme's colours
defineProps<{ hunks: Hunk[] }>()
</script>

<template>
  <div class="diff-view font-mono text-[11px] leading-[18px]">
    <div v-for="(hunk, h) in hunks" :key="h">
      <div
        v-if="hunk.header"
        data-test="diff-hunk"
        class="px-3 py-0.5 theme-text-muted theme-bg-secondary"
      >
        {{ hunk.header }}
      </div>
      <div
        v-for="(line, l) in hunk.lines"
        :key="l"
        class="flex whitespace-pre"
        :class="{ 'diff-add': line.kind === 'add', 'diff-del': line.kind === 'del' }"
      >
        <span class="w-6 flex-none select-none text-center theme-text-muted">{{
          line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''
        }}</span>
        <span
          :data-test="
            line.kind === 'add' ? 'diff-add' : line.kind === 'del' ? 'diff-del' : 'diff-same'
          "
          class="min-w-0 flex-1 pr-3"
          >{{ line.text }}</span
        >
      </div>
    </div>
    <p v-if="hunks.length === 0" class="px-3 py-2 theme-text-muted">No change</p>
  </div>
</template>

<style>
.diff-view .diff-add {
  /* Green on its own fill fails AA in light: the fill marks the line, the text stays readable */
  background: color-mix(in srgb, var(--success-color) 10%, transparent);
  color: var(--text-primary);
}
.diff-view .diff-del {
  background: color-mix(in srgb, var(--error-color) 10%, transparent);
  color: var(--error-color);
}
</style>

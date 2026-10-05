<script setup lang="ts">
import { ArrowDownToLine, FolderOpen, Terminal, Database, Box } from 'lucide-vue-next'
import LogoMark from '../UI/LogoMark.vue'

// No projects yet: one folder to choose or drop, and three lines on what the app does
defineProps<{ dragging: boolean }>()
const emit = defineEmits<{ choose: [] }>()
</script>

<template>
  <div class="flex w-[560px] max-w-full flex-col items-center text-center">
    <LogoMark :size="40" />
    <h1 class="m-0 mt-4 text-xl font-semibold theme-text-primary">Open a Laravel project</h1>
    <p class="m-0 mt-1.5 text-[12.5px] theme-text-muted">
      Any folder with an <span class="font-mono theme-text-secondary">artisan</span> file.
    </p>
    <div
      class="mt-6 flex h-[170px] w-full flex-col items-center justify-center gap-3 rounded-[10px] border-[1.5px] border-dashed theme-text-muted"
      :class="dragging ? 'border-[var(--accent-color)]' : 'theme-border'"
    >
      <ArrowDownToLine class="h-5 w-5" />
      <span class="text-xs">Drop the folder here</span>
      <button
        data-test="first-run-choose"
        type="button"
        class="inline-flex h-[26px] items-center gap-1.5 rounded-[5px] px-3 text-xs font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="emit('choose')"
      >
        <FolderOpen class="h-3.5 w-3.5" /> Choose folder…
        <span class="font-mono opacity-60">⌘O</span>
      </button>
    </div>
    <div class="mt-7 grid w-full grid-cols-3 gap-2.5 text-left text-xs">
      <div class="border-t theme-border pt-2.5">
        <div class="flex items-center gap-1.5 theme-text-primary">
          <Terminal class="h-3 w-3" /> Run code
        </div>
        <div class="mt-1 text-[11px] theme-text-muted">Through the project's own Tinker</div>
      </div>
      <div class="border-t theme-border pt-2.5">
        <div class="flex items-center gap-1.5 theme-text-primary">
          <Database class="h-3 w-3" /> See what it did
        </div>
        <div class="mt-1 text-[11px] theme-text-muted">Queries, HTTP calls and logs per run</div>
      </div>
      <div class="border-t theme-border pt-2.5">
        <div class="flex items-center gap-1.5 theme-text-primary">
          <Box class="h-3 w-3" /> Where it runs
        </div>
        <div class="mt-1 text-[11px] theme-text-muted">Local PHP, Sail, Docker or SSH</div>
      </div>
    </div>
  </div>
</template>

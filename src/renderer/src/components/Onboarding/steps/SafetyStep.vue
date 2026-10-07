<script setup lang="ts">
import LogoMark from '../../UI/LogoMark.vue'

// Step 1: what Run does, said plainly, under a centred welcome
const LINES = [
  [
    'Code runs for real',
    "Through your project's own Tinker, against its own database and services."
  ],
  ['Nothing is rolled back', 'A delete is a delete. Use a development or test database.'],
  [
    'Production is marked red',
    'The project button and the status bar say so, and the assistant cannot write there unless you allow it.'
  ]
] as const
</script>

<template>
  <div>
    <div class="mb-5 flex flex-col items-center gap-2.5 border-b theme-border pb-4 text-center">
      <LogoMark :size="46" />
      <div>
        <div class="text-lg font-semibold theme-text-primary">Welcome to Laradebug</div>
        <div class="mt-1 text-xs theme-text-secondary">Four short steps, then open a project.</div>
      </div>
    </div>
    <h2 class="m-0 text-base font-semibold theme-text-primary">Before you run</h2>
    <p class="mb-4 mt-1 text-xs theme-text-secondary">What happens when you press Run.</p>
    <div class="flex flex-col gap-2.5">
      <div
        v-for="([title, body], i) in LINES"
        :key="title"
        data-test="safety-line"
        class="flex items-start gap-3 rounded-[7px] border theme-border px-3.5 py-3 theme-bg-primary"
      >
        <span
          class="grid h-[22px] w-[22px] flex-none place-items-center rounded-full border border-[var(--accent-color)] font-mono text-[11px] font-semibold theme-accent theme-accent-soft"
          >{{ i + 1 }}</span
        >
        <div>
          <div class="text-[13px] font-medium theme-text-primary">{{ title }}</div>
          <div class="mt-0.5 text-xs leading-relaxed theme-text-secondary">{{ body }}</div>
        </div>
      </div>
    </div>
  </div>
</template>

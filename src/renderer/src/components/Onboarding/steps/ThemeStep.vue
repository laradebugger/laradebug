<script setup lang="ts">
import { computed } from 'vue'
import { Check } from 'lucide-vue-next'
import { appThemes } from '../../../themes/app'
import { usePrefSave } from '../../Settings/pages/usePrefSave'

// Step 2: System, Dark or Light, each previewed in its own colours; a click applies and saves
const { store, save } = usePrefSave()
const current = computed(() => store.settings.theme)
// System shows both: the light window with the dark one over its left half
const CARDS = [
  { value: 'system', label: 'System', layers: [appThemes.light, appThemes.dark] },
  { value: 'dark', label: 'Dark', layers: [appThemes.dark] },
  { value: 'light', label: 'Light', layers: [appThemes.light] }
] as const
</script>

<template>
  <div>
    <h2 class="m-0 text-base font-semibold theme-text-primary">Theme</h2>
    <p class="mb-4 mt-1 text-xs theme-text-secondary">
      It changes as you click. System follows macOS, day and night.
    </p>
    <div class="grid grid-cols-3 gap-2.5">
      <button
        v-for="c in CARDS"
        :key="c.value"
        data-test="theme-card"
        :data-value="c.value"
        type="button"
        :aria-pressed="current === c.value"
        class="flex flex-col items-stretch gap-2.5 rounded-[7px] border p-2.5 text-left theme-bg-primary"
        :class="current === c.value ? 'theme-edge-focus' : 'theme-border hover:theme-edge'"
        @click="save('theme', c.value)"
      >
        <!-- items-stretch above: Chromium gives a <button> align-items: flex-start -->
        <span class="grid h-[110px]">
          <span
            v-for="(colours, i) in c.layers"
            :key="i"
            data-test="theme-preview"
            class="flex flex-col overflow-hidden rounded-[5px] border [grid-area:1/1]"
            :style="{
              background: colours.bgPrimary,
              borderColor: colours.border,
              clipPath: i > 0 ? 'inset(0 50% 0 0)' : undefined
            }"
          >
            <span
              class="h-3.5 border-b"
              :style="{ background: colours.bgSecondary, borderColor: colours.border }"
            ></span>
            <span class="flex flex-1">
              <span
                class="w-[28%] border-r"
                :style="{ background: colours.bgSecondary, borderColor: colours.border }"
              ></span>
              <span class="flex flex-1 flex-col gap-1.5 p-2">
                <span
                  class="h-1.5 w-3/5 rounded-sm"
                  :style="{ background: colours.textSecondary }"
                ></span>
                <span class="h-1.5 w-2/5 rounded-sm" :style="{ background: colours.query }"></span>
                <span
                  class="h-1.5 w-1/2 rounded-sm"
                  :style="{ background: colours.textMuted }"
                ></span>
                <span
                  class="mt-auto h-2.5 w-8 self-end rounded-[3px]"
                  :style="{ background: colours.accent }"
                ></span>
              </span>
            </span>
          </span>
        </span>
        <span class="flex items-center gap-2 text-xs font-medium theme-text-primary">
          {{ c.label }}
          <Check v-if="current === c.value" class="ml-auto h-3.5 w-3.5 theme-accent" />
        </span>
      </button>
    </div>
  </div>
</template>

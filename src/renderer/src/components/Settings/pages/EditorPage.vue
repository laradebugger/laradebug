<script setup lang="ts">
import { computed } from 'vue'
import PrefRow from '../parts/PrefRow.vue'
import { usePrefSave } from './usePrefSave'
import { DEFAULT_SETTINGS } from '../../../stores/settingsStore'

// The code editor's font
const { store, save, saveMany } = usePrefSave()
const s = computed(() => store.settings)
const FONTS = ['Menlo', 'SF Mono', 'Monaco', 'Geist Mono', 'Fira Code', 'JetBrains Mono']

function step(
  key: 'editorFontSize' | 'editorLineHeight',
  by: number,
  min: number,
  max: number
): void {
  const next = s.value[key] + by
  if (next < min || next > max) return
  void save(key, next)
}

async function reset(): Promise<void> {
  await saveMany({
    editorFontFamily: DEFAULT_SETTINGS.editorFontFamily,
    editorFontSize: DEFAULT_SETTINGS.editorFontSize,
    editorLineHeight: DEFAULT_SETTINGS.editorLineHeight
  })
}
defineExpose({ reset })

const stepper =
  'grid h-6 w-6 place-items-center rounded theme-bg-tertiary theme-text-secondary hover:theme-text-primary disabled:opacity-40'
</script>

<template>
  <div>
    <PrefRow title="Font family" description="The editor's font" pref-key="editorFontFamily">
      <select
        aria-label="Font family"
        :value="s.editorFontFamily"
        class="h-[26px] rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
        :style="{ fontFamily: s.editorFontFamily }"
        @change="(e) => save('editorFontFamily', (e.target as HTMLSelectElement).value)"
      >
        <option v-for="f in FONTS" :key="f" :value="f" :style="{ fontFamily: f }">{{ f }}</option>
      </select>
    </PrefRow>
    <PrefRow title="Font size" description="In pixels, 10–24" pref-key="editorFontSize">
      <button
        class="btn-quiet"
        type="button"
        aria-label="Smaller font"
        :class="stepper"
        :disabled="s.editorFontSize <= 10"
        @click="step('editorFontSize', -1, 10, 24)"
      >
        −
      </button>
      <span class="w-7 text-center font-mono text-xs theme-text-primary">{{
        s.editorFontSize
      }}</span>
      <button
        class="btn-quiet"
        type="button"
        aria-label="Larger font"
        :class="stepper"
        :disabled="s.editorFontSize >= 24"
        @click="step('editorFontSize', 1, 10, 24)"
      >
        +
      </button>
    </PrefRow>
    <PrefRow title="Line height" description="In pixels, 16–40" pref-key="editorLineHeight">
      <button
        class="btn-quiet"
        type="button"
        aria-label="Shorter lines"
        :class="stepper"
        :disabled="s.editorLineHeight <= 16"
        @click="step('editorLineHeight', -2, 16, 40)"
      >
        −
      </button>
      <span class="w-7 text-center font-mono text-xs theme-text-primary">{{
        s.editorLineHeight
      }}</span>
      <button
        class="btn-quiet"
        type="button"
        aria-label="Taller lines"
        :class="stepper"
        :disabled="s.editorLineHeight >= 40"
        @click="step('editorLineHeight', 2, 16, 40)"
      >
        +
      </button>
    </PrefRow>
  </div>
</template>

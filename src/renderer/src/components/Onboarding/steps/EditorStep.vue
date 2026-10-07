<script setup lang="ts">
import { computed, ref } from 'vue'
import { Check } from 'lucide-vue-next'
import { EXTERNAL_EDITOR_OPTIONS } from '@shared/types'
import { usePrefSave } from '../../Settings/pages/usePrefSave'

// Step 4: where files open. Atom is discontinued: left out here, still valid in Preferences
const { store, save, saveMany } = usePrefSave()
const editors = EXTERNAL_EDITOR_OPTIONS.filter((e) => e.value !== 'atom' && e.value !== 'custom')
const current = computed(() => store.settings.externalEditor)
const custom = ref(store.settings.externalEditorCustomCommand ?? '')
function saveCustom(): void {
  const v = custom.value.trim()
  if (v) void saveMany({ externalEditor: 'custom', externalEditorCustomCommand: v })
}
</script>

<template>
  <div>
    <h2 class="m-0 text-base font-semibold theme-text-primary">Editor</h2>
    <p class="mb-4 mt-1 text-xs theme-text-secondary">Where files open from the file browser.</p>
    <div class="grid grid-cols-3 gap-2">
      <button
        v-for="e in editors"
        :key="e.value"
        data-test="editor-card"
        :data-value="e.value"
        type="button"
        :aria-pressed="current === e.value"
        class="flex items-center gap-2 rounded-[7px] border px-3 py-2.5 text-left text-xs font-medium theme-bg-primary theme-text-primary"
        :class="current === e.value ? 'theme-edge-focus' : 'theme-border hover:theme-edge'"
        @click="save('externalEditor', e.value)"
      >
        {{ e.label }}
        <Check v-if="current === e.value" class="ml-auto h-3.5 w-3.5 theme-accent" />
      </button>
    </div>
    <label class="mt-3.5 flex flex-col gap-1.5">
      <span class="text-[10px] font-medium uppercase tracking-[.06em] theme-text-secondary"
        >Or your own command or app path</span
      >
      <input
        v-model="custom"
        data-test="editor-custom"
        type="text"
        spellcheck="false"
        placeholder="e.g. nvim, or /Applications/Nova.app"
        class="h-7 rounded-[5px] border px-2.5 font-mono text-xs theme-bg-primary theme-text-primary"
        :class="current === 'custom' ? 'theme-edge-focus' : 'theme-edge focus:theme-edge-focus'"
        @blur="saveCustom"
        @keydown.enter="saveCustom"
      />
    </label>
    <p class="mb-0 mt-3.5 text-[11.5px] theme-text-muted">
      Used by Open in editor in the file browser, and for a file in an exception trace.
    </p>
  </div>
</template>

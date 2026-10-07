<script setup lang="ts">
import { computed } from 'vue'
import { EXTERNAL_EDITOR_OPTIONS, type ExternalEditor } from '@shared/types'
import PrefRow from '../parts/PrefRow.vue'
import PrefSection from '../parts/PrefSection.vue'
import PrefToggle from '../parts/PrefToggle.vue'
import PrefText from '../parts/PrefText.vue'
import { usePrefSave } from './usePrefSave'
import { DEFAULT_SETTINGS } from '../../../stores/settingsStore'

// The app as a whole: its theme, the editor files open in, experiments
const { store, save, saveMany } = usePrefSave()
const s = computed(() => store.settings)
const switcher = computed(() => s.value.featureFlags?.databaseConnectionSwitcher ?? false)

async function reset(): Promise<void> {
  await saveMany({
    theme: DEFAULT_SETTINGS.theme,
    externalEditor: DEFAULT_SETTINGS.externalEditor,
    externalEditorCustomCommand: DEFAULT_SETTINGS.externalEditorCustomCommand,
    featureFlags: DEFAULT_SETTINGS.featureFlags
  })
}
defineExpose({ reset })

const select =
  'h-[26px] rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus'
</script>

<template>
  <div>
    <PrefRow title="Theme" description="The app's colours" pref-key="theme">
      <select
        aria-label="Theme"
        :value="s.theme"
        :class="select"
        @change="
          (e) => save('theme', (e.target as HTMLSelectElement).value as 'dark' | 'light' | 'system')
        "
      >
        <option value="system">System</option>
        <option value="dark">Dark</option>
        <option value="light">Light</option>
      </select>
    </PrefRow>

    <PrefSection title="External editor" />
    <PrefRow
      title="Preferred editor"
      description="Opens files from the file browser"
      pref-key="externalEditor"
    >
      <select
        aria-label="Preferred editor"
        :value="s.externalEditor"
        :class="select"
        @change="
          (e) => save('externalEditor', (e.target as HTMLSelectElement).value as ExternalEditor)
        "
      >
        <option v-for="o in EXTERNAL_EDITOR_OPTIONS" :key="o.value" :value="o.value">
          {{ o.label }}
        </option>
      </select>
    </PrefRow>
    <PrefRow
      v-if="s.externalEditor === 'custom'"
      title="Custom command"
      description="A command on your PATH, e.g. nvim"
      pref-key="externalEditorCustomCommand"
    >
      <PrefText
        :model-value="s.externalEditorCustomCommand"
        label="Custom command"
        placeholder="nvim"
        mono
        @commit="(v) => save('externalEditorCustomCommand', v)"
      />
    </PrefRow>

    <PrefSection title="Experimental" />
    <PrefRow
      title="Database connection switcher"
      description="A dropdown in the drawer to switch between connections"
      pref-key="featureFlags.databaseConnectionSwitcher"
    >
      <PrefToggle
        :model-value="switcher"
        label="Database connection switcher"
        @update:model-value="
          (v) => save('featureFlags', { ...(s.featureFlags ?? {}), databaseConnectionSwitcher: v })
        "
      />
    </PrefRow>
  </div>
</template>

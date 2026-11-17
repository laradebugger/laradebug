<script setup lang="ts">
import { computed } from 'vue'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import PrefRow from '../parts/PrefRow.vue'
import PrefSection from '../parts/PrefSection.vue'
import PrefToggle from '../parts/PrefToggle.vue'
import PrefNumber from '../parts/PrefNumber.vue'
import { usePrefSave } from './usePrefSave'
import { DEFAULT_SETTINGS } from '../../../stores/settingsStore'

// Capture: the debugger server, how long a run may take, how much of each result is kept, and
// whether the capture column waits for its first row
const { store, save, saveMany } = usePrefSave()
const s = computed(() => store.settings)
const capture = computed(() => s.value.valueCapture ?? DEFAULT_VALUE_CAPTURE)

const seconds = (ms: number) => `${Math.round(ms / 1000)}s`
function saveCapture(patch: Partial<typeof DEFAULT_VALUE_CAPTURE>): Promise<void> {
  return save('valueCapture', { ...capture.value, ...patch })
}
function slider(e: Event): number {
  return Number((e.target as HTMLInputElement).value)
}

async function reset(): Promise<void> {
  await saveMany({
    rayAutoStart: DEFAULT_SETTINGS.rayAutoStart,
    rayPort: DEFAULT_SETTINGS.rayPort,
    defaultTimeout: DEFAULT_SETTINGS.defaultTimeout,
    debuggerGracePeriod: DEFAULT_SETTINGS.debuggerGracePeriod,
    valueCapture: DEFAULT_SETTINGS.valueCapture,
    hideEmptyCaptures: true
  })
}
defineExpose({ reset })
</script>

<template>
  <div>
    <PrefSection title="Debugger server" />
    <PrefRow
      title="Auto-start server"
      description="Start the debugger server when the app launches"
      pref-key="rayAutoStart"
    >
      <PrefToggle
        :model-value="s.rayAutoStart"
        label="Auto-start server"
        @update:model-value="(v) => save('rayAutoStart', v)"
      />
    </PrefRow>
    <PrefRow
      title="Server port"
      description="Where ray() sends to. LaraDumps always uses 9191"
      pref-key="rayPort"
    >
      <PrefNumber
        :model-value="s.rayPort"
        :min="1024"
        :max="65535"
        label="Server port"
        @commit="(v) => save('rayPort', v)"
      />
    </PrefRow>

    <PrefSection title="Runs" />
    <PrefRow
      title="Execution timeout"
      description="Longest a Tinker run may take"
      pref-key="defaultTimeout"
    >
      <span class="font-mono text-[11px] theme-text-secondary">{{
        seconds(s.defaultTimeout)
      }}</span>
      <input
        type="range"
        aria-label="Execution timeout"
        min="5000"
        max="120000"
        step="5000"
        :value="s.defaultTimeout"
        class="w-40 accent-[var(--accent-color)]"
        @change="(e) => save('defaultTimeout', slider(e))"
      />
    </PrefRow>
    <PrefRow
      title="Event grace period"
      description="How long after a run late debugger events still count"
      pref-key="debuggerGracePeriod"
    >
      <span class="font-mono text-[11px] theme-text-secondary">{{
        seconds(s.debuggerGracePeriod)
      }}</span>
      <input
        type="range"
        aria-label="Event grace period"
        min="0"
        max="30000"
        step="1000"
        :value="s.debuggerGracePeriod"
        class="w-40 accent-[var(--accent-color)]"
        @change="(e) => save('debuggerGracePeriod', slider(e))"
      />
    </PrefRow>

    <PrefSection title="Captured values" />
    <PrefRow
      title="Items per level"
      description="Array entries, collection items and object properties kept"
      pref-key="valueCapture.maxItems"
    >
      <PrefNumber
        :model-value="capture.maxItems"
        :min="10"
        :max="5000"
        :step="10"
        label="Items per level"
        @commit="(v) => saveCapture({ maxItems: v })"
      />
    </PrefRow>
    <PrefRow
      title="String length"
      description="Kilobytes kept per string"
      pref-key="valueCapture.maxString"
    >
      <PrefNumber
        :model-value="Math.round(capture.maxString / 1000)"
        :min="1"
        :max="1000"
        unit="KB"
        label="String length"
        @commit="(v) => saveCapture({ maxString: v * 1000 })"
      />
    </PrefRow>
    <PrefRow
      title="Depth"
      description="Nesting kept before a value is folded"
      pref-key="valueCapture.maxDepth"
    >
      <PrefNumber
        :model-value="capture.maxDepth"
        :min="2"
        :max="20"
        label="Depth"
        @commit="(v) => saveCapture({ maxDepth: v })"
      />
    </PrefRow>

    <PrefSection title="Panels" />
    <PrefRow
      title="Hide the capture column until it has something"
      description="Output takes the width until a query, request, log or dump arrives; clearing every panel hides it again"
      pref-key="hideEmptyCaptures"
    >
      <PrefToggle
        :model-value="s.hideEmptyCaptures !== false"
        label="Hide the capture column until it has something"
        @update:model-value="(v) => save('hideEmptyCaptures', v)"
      />
    </PrefRow>
  </div>
</template>

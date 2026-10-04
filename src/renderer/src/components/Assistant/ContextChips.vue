<script setup lang="ts">
import { ref } from 'vue'
import { Plus, X } from 'lucide-vue-next'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import BaseModal from '../UI/BaseModal.vue'
import AttachMenu from './AttachMenu.vue'

// What the next message carries: the delta, what the user focused, what they pinned — and the + to add
const ai = useAI()
const store = useAIStore()
const showRuns = ref(false)
const showAttach = ref(false)

function remove(id: string, automatic: boolean) {
  if (automatic) store.dismissAutomatic(id)
  else store.removeChip(id)
}
function chooseRuns(choice: 'all' | 'latest' | 'none') {
  store.setRunsChoice(choice)
  showRuns.value = false
}
const RUNS_CHOICES: { id: 'all' | 'latest' | 'none'; label: string }[] = [
  { id: 'all', label: 'Every run in full' },
  { id: 'latest', label: 'The latest in full, the others as one line' },
  { id: 'none', label: 'No runs' }
]
</script>

<template>
  <div class="flex flex-wrap items-center gap-1 px-3 pt-2">
    <span
      v-for="chip in ai.chips.value"
      :key="chip.id"
      data-test="chip"
      :data-chip-id="chip.id"
      class="flex h-5 items-center gap-1 rounded px-1.5 font-mono text-[10px] theme-bg-tertiary theme-text-secondary"
    >
      <button
        v-if="chip.id === 'runs'"
        type="button"
        class="hover:theme-text-primary"
        :title="`Runs since your last message: ${store.runsChoice}`"
        @click="showRuns = true"
      >
        {{ chip.label }}
      </button>
      <span v-else>{{ chip.label }}</span>
      <button
        data-test="chip-remove"
        type="button"
        class="grid h-3.5 w-3.5 place-items-center rounded theme-text-muted hover:theme-text-primary"
        :aria-label="`Remove ${chip.label}`"
        @click="remove(chip.id, chip.automatic)"
      >
        <X class="h-2.5 w-2.5" />
      </button>
    </span>
    <button
      data-test="attach"
      type="button"
      class="flex h-5 items-center gap-1 rounded border border-dashed theme-border px-1.5 text-[10px] theme-text-muted hover:theme-text-primary"
      title="Attach a file, request, log, dump or earlier runs"
      @click="showAttach = true"
    >
      <Plus class="h-2.5 w-2.5" />
      file, request
    </button>

    <BaseModal
      :open="showRuns"
      title="Runs since your last message"
      size="sm"
      anchor="top"
      @close="showRuns = false"
    >
      <div data-test="runs-menu" class="p-1 text-xs">
        <button
          v-for="c in RUNS_CHOICES"
          :key="c.id"
          :data-test="`runs-${c.id}`"
          type="button"
          role="menuitemradio"
          :aria-checked="store.runsChoice === c.id"
          class="block w-full rounded px-2 py-1 text-left hover:theme-bg-hover"
          :class="store.runsChoice === c.id ? 'theme-text-primary' : 'theme-text-secondary'"
          @click="chooseRuns(c.id)"
        >
          {{ c.label }}
        </button>
      </div>
    </BaseModal>
    <AttachMenu :open="showAttach" @close="showAttach = false" />
  </div>
</template>

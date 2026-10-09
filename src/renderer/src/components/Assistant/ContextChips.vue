<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import {
  Bug,
  Check,
  Code,
  Database,
  FileText,
  Globe,
  History,
  Plus,
  ScrollText,
  Table2,
  TextSelect,
  TriangleAlert,
  FileCode2
} from 'lucide-vue-next'
import type { AIAttachment } from '@shared/types'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import BaseModal from '../UI/BaseModal.vue'
import AttachMenu from './AttachMenu.vue'

// What the next message carries: the delta, what the user focused, what they pinned — and the + to add
const ai = useAI()
const store = useAIStore()
const showRuns = ref(false)
const showAttach = ref(false)

const ICONS: Record<AIAttachment['kind'], Component | null> = {
  code: Code,
  runs: History,
  result: null, // the accent #N is its icon
  query: Database,
  request: Globe,
  warning: TriangleAlert,
  exception: TriangleAlert,
  selection: TextSelect,
  table: Table2,
  file: FileText,
  log: ScrollText,
  dump: Bug,
  earlierRuns: History,
  migrations: FileCode2,
  diskFile: FileText,
  image: null, // its thumbnail is its icon
  pdf: FileText
}

function remove(id: string, automatic: boolean) {
  if (automatic) store.dismissAutomatic(id)
  else store.removeChip(id)
}

const RUNS_CHOICES: { id: 'all' | 'latest' | 'none'; label: string; detail: string }[] = [
  {
    id: 'latest',
    label: 'Latest in full',
    detail: 'The newest run with its results, queries and requests; older ones as one line each'
  },
  {
    id: 'all',
    label: 'All in full',
    detail: 'Every run since your last message, in full — the biggest message'
  },
  {
    id: 'none',
    label: 'No runs',
    detail: 'Only your question; the model keeps what it already saw'
  }
]
const runsSuffix = computed(() =>
  store.runsChoice === 'all' ? ' · all in full' : store.runsChoice === 'none' ? ' · none' : ''
)
function chooseRuns(choice: 'all' | 'latest' | 'none') {
  store.setRunsChoice(choice)
  showRuns.value = false
}
</script>

<template>
  <div class="flex flex-wrap items-center gap-1.5 text-[11px]">
    <span
      v-for="chip in ai.chips.value"
      :key="chip.id"
      data-test="chip"
      :data-chip-id="chip.id"
      class="inline-flex h-[22px] items-center gap-1.5 rounded-full border theme-border px-2 theme-bg-primary theme-text-secondary"
    >
      <span v-if="chip.attachment.kind === 'result'" class="font-mono theme-accent"
        >#{{ chip.attachment.index }}</span
      >
      <img
        v-else-if="chip.attachment.kind === 'image' && chip.attachment.data"
        data-test="chip-thumb"
        :src="`data:${chip.attachment.mediaType};base64,${chip.attachment.data}`"
        alt=""
        class="-ml-1 h-4 w-4 flex-none rounded-sm object-cover"
      />
      <component
        :is="ICONS[chip.attachment.kind]"
        v-else-if="ICONS[chip.attachment.kind]"
        class="h-[11px] w-[11px] flex-none theme-text-muted"
      />
      <button
        v-if="chip.id === 'runs'"
        type="button"
        class="btn-quiet"
        title="Which runs go with this message"
        @click="showRuns = true"
      >
        {{ chip.label }}{{ runsSuffix }}
      </button>
      <span v-else>{{ chip.label }}</span>
      <button
        data-test="chip-remove"
        type="button"
        class="btn-quiet -mr-0.5 grid h-4 w-4 place-items-center rounded-full"
        :aria-label="`Remove ${chip.label}`"
        @click="remove(chip.id, chip.automatic)"
      >
        ×
      </button>
    </span>
    <button
      data-test="attach"
      type="button"
      class="btn-secondary inline-flex h-[22px] items-center gap-1 rounded-full border-dashed px-2"
      title="Attach a file, request, log, dump or earlier runs"
      @click="showAttach = true"
    >
      <Plus class="h-[11px] w-[11px]" />
      file, request
    </button>

    <BaseModal
      :open="showRuns"
      title="Runs with this message"
      size="sm"
      anchor="top"
      initial-focus="[aria-checked=true]"
      @close="showRuns = false"
    >
      <div data-test="runs-menu" class="p-1.5" role="menu">
        <button
          v-for="c in RUNS_CHOICES"
          :key="c.id"
          :data-test="`runs-${c.id}`"
          type="button"
          role="menuitemradio"
          :aria-checked="store.runsChoice === c.id"
          class="btn-row flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left"
          @click="chooseRuns(c.id)"
        >
          <Check
            class="mt-0.5 h-3.5 w-3.5 flex-none"
            :class="store.runsChoice === c.id ? 'theme-accent' : 'opacity-0'"
          />
          <span class="min-w-0">
            <span
              class="block text-xs"
              :class="store.runsChoice === c.id ? 'theme-text-primary' : 'theme-text-secondary'"
              >{{ c.label }}</span
            >
            <span class="block text-[11px] leading-snug theme-text-muted">{{ c.detail }}</span>
          </span>
        </button>
      </div>
    </BaseModal>
    <AttachMenu :open="showAttach" @close="showAttach = false" />
  </div>
</template>

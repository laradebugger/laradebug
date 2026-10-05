<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { FileCode } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import DiffView from './DiffView.vue'
import { diffLines, hunks, diffStats, type Hunk } from '../../utils/diff'

// Apply to file from an answer: what the write changes, against the file on disk, before it happens
const props = defineProps<{ file: string; root: string; content: string }>()
const emit = defineEmits<{ close: []; write: [] }>()

const loaded = ref(false)
const current = ref<string | null>(null) // null: the file does not exist yet
watch(
  () => [props.file, props.root] as const,
  async () => {
    loaded.value = false
    try {
      const read = await window.electronAPI.readFile(`${props.root}/${props.file}`)
      current.value = read.editable ? read.content : null
    } catch {
      current.value = null
    }
    loaded.value = true
  },
  { immediate: true }
)
const lines = computed(() => diffLines(current.value ?? '', props.content))
const stats = computed(() => diffStats(lines.value))
const view = computed<Hunk[]>(() => {
  if (!loaded.value) return []
  return current.value === null ? [{ header: '', lines: lines.value }] : hunks(lines.value)
})
const title = computed(() => `Apply to ${props.file}`)
</script>

<template>
  <BaseModal :open="true" :title="title" size="lg" @close="emit('close')" @confirm="emit('write')">
    <div class="flex h-9 items-center gap-2 border-b theme-border px-3 text-[12px]">
      <FileCode class="h-3.5 w-3.5 theme-accent" />
      <span class="min-w-0 truncate font-medium theme-text-primary">{{ file }}</span>
      <span v-if="loaded && current === null" class="theme-text-muted">· new file</span>
      <span data-test="apply-stats" class="ml-auto font-mono text-[11px]">
        <span class="text-success">+{{ stats.added }}</span>
        <span class="text-error"> −{{ stats.removed }}</span>
      </span>
    </div>
    <div class="max-h-[60vh] overflow-auto theme-bg-primary">
      <DiffView v-if="loaded" :hunks="view" />
      <p v-else class="px-3 py-2 text-[11px] theme-text-muted">Reading the file…</p>
    </div>
    <template #footer>
      <button
        data-test="apply-cancel"
        type="button"
        class="flex h-7 items-center rounded border theme-border px-2.5 text-xs theme-text-secondary hover:theme-text-primary"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        data-test="apply-write"
        type="button"
        class="flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="emit('write')"
      >
        Write <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Play, Check, X, Sparkles } from 'lucide-vue-next'
import type { SqlProposal } from '@shared/types'
import DiffView from '../Assistant/DiffView.vue'
import { diffLines, hunks } from '../../utils/diff'
import { statementKind } from '@shared/sql'

// What the ask line answered: one line, the query as a diff against the editor, Apply and run
const props = defineProps<{ proposal: SqlProposal; current: string }>()
const emit = defineEmits<{ apply: [sql: string]; applyRun: [sql: string]; dismiss: [] }>()

const rootRef = ref<HTMLElement | null>(null)
const view = computed(() =>
  props.proposal.sql === null ? [] : hunks(diffLines(props.current, props.proposal.sql))
)
const unchanged = computed(
  () => props.proposal.sql !== null && props.proposal.sql.trim() === props.current.trim()
)

// A proposal that writes is applied, never run from here: the user reads it in the editor first
const kind = computed(() =>
  props.proposal.sql === null ? null : statementKind(props.proposal.sql)
)
const canRun = computed(() => kind.value === 'read')

function onKeydown(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canRun.value && props.proposal.sql) {
    e.preventDefault()
    emit('applyRun', props.proposal.sql)
  } else if (e.key === 'Escape') {
    e.preventDefault()
    emit('dismiss')
  }
}
</script>

<template>
  <div
    ref="rootRef"
    data-test="proposal-card"
    tabindex="-1"
    class="flex-none border-b theme-border text-[12px] outline-none theme-bg-primary"
    @keydown="onKeydown"
  >
    <div class="flex min-h-8 items-start gap-2 px-3 py-1.5">
      <Sparkles class="mt-0.5 h-3.5 w-3.5 flex-none theme-accent" />
      <p data-test="proposal-explanation" class="m-0 min-w-0 flex-1 theme-text-primary">
        {{ proposal.explanation || (proposal.sql ? 'A new query' : 'No answer') }}
      </p>
      <span
        v-if="kind"
        data-test="proposal-kind"
        class="flex-none rounded px-1.5 text-[10px] uppercase tracking-[.06em]"
        :class="kind === 'read' ? 'kind-read' : 'kind-write'"
        >{{ kind === 'read' ? 'read-only' : 'write' }}</span
      >
      <span class="flex-none text-[10px] uppercase tracking-[.08em] theme-text-muted"
        >proposal</span
      >
    </div>
    <div v-if="proposal.sql !== null" class="max-h-64 overflow-auto border-t theme-border">
      <p v-if="unchanged" class="px-3 py-2 text-[11px] theme-text-muted">
        The same query as in the editor.
      </p>
      <DiffView v-else :hunks="view" />
    </div>
    <div class="flex items-center gap-1.5 border-t theme-border px-3 py-1.5">
      <button
        v-if="canRun"
        data-test="proposal-apply-run"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2.5 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="emit('applyRun', proposal.sql!)"
      >
        <Play class="h-3 w-3" /> Apply and run
        <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
      <button
        v-if="proposal.sql !== null"
        data-test="proposal-apply"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 text-[11px] theme-text-secondary hover:theme-text-primary"
        @click="emit('apply', proposal.sql!)"
      >
        <Check class="h-3 w-3" /> Apply
      </button>
      <button
        data-test="proposal-dismiss"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 text-[11px] theme-text-muted hover:theme-text-primary"
        @click="emit('dismiss')"
      >
        <X class="h-3 w-3" /> Dismiss <kbd class="font-mono text-[10px] opacity-60">⎋</kbd>
      </button>
    </div>
  </div>
</template>

<style scoped>
/* The fill says read or write; ok and warn text on their own fill fails AA in light */
.kind-read {
  background: color-mix(in srgb, var(--success-color) 12%, transparent);
  color: var(--text-primary);
}
.kind-write {
  background: color-mix(in srgb, var(--warning-color) 12%, transparent);
  color: var(--text-primary);
}
</style>

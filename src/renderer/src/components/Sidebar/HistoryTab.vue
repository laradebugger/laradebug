<script setup lang="ts">
import { computed, ref } from 'vue'
import { Search, Trash2 } from 'lucide-vue-next'
import type { RunHistoryEntry } from '@shared/types'
import { useHistoryStore } from '../../stores/historyStore'
import { groupByDay, summaryLine, timeLabel } from '../../utils/history'

// Every run of this project, newest first, each with what it came to; one click puts it back in the editor
const emit = defineEmits<{ load: [code: string]; clear: []; snippet: [code: string] }>()
const store = useHistoryStore()
const filter = ref('')

const firstLine = (code: string) =>
  code
    .split('\n')
    .find((l) => l.trim())
    ?.trim() ?? '(empty)'
const line = (e: RunHistoryEntry) => {
  const base = e.summary
    ? e.summary.status === 'error'
      ? e.summary.line
      : summaryLine(e.summary)
    : null
  if (!e.codeCut) return base
  return base ? `${base} · code cut at 20 KB` : 'code cut at 20 KB'
}
const visible = computed(() => {
  const q = filter.value.trim().toLowerCase()
  return store.entries.filter(
    (e) => !q || e.code.toLowerCase().includes(q) || (line(e) ?? '').toLowerCase().includes(q)
  )
})
const groups = computed(() => groupByDay(visible.value))

function onKeydown(e: KeyboardEvent, code: string): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    emit('load', code)
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const list = (e.currentTarget as HTMLElement).closest('[data-test="runs"]')
    const rows = [...(list?.querySelectorAll<HTMLElement>('[data-test="run"]') ?? [])]
    const i = rows.indexOf(e.currentTarget as HTMLElement)
    rows[i + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }
}
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div class="flex flex-none items-center gap-1 border-b theme-border p-2">
      <label
        class="flex h-6 min-w-0 flex-1 items-center gap-1.5 rounded border theme-edge focus-within:theme-edge-focus px-2 text-[11px] theme-bg-primary theme-text-muted focus-within:border-[var(--accent-color)]"
      >
        <Search class="h-3 w-3 flex-none" />
        <input
          v-model="filter"
          data-test="filter"
          type="text"
          placeholder="Filter runs"
          class="input-bare min-w-0 flex-1 theme-text-primary placeholder:theme-text-muted focus:outline-none"
        />
      </label>
      <button
        data-test="clear-history"
        type="button"
        class="grid h-6 w-6 flex-none place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        title="Clear history…"
        :disabled="store.entries.length === 0"
        @click="emit('clear')"
      >
        <Trash2 class="h-3.5 w-3.5" />
      </button>
    </div>
    <div data-test="runs" class="min-h-0 flex-1 overflow-y-auto py-1">
      <p v-if="store.entries.length === 0" class="px-3 py-4 text-[11px] theme-text-muted">
        No runs yet — the first one lands here.
      </p>
      <template v-for="g in groups" :key="g.label">
        <div
          data-test="day"
          class="px-3 pb-1 pt-2.5 text-[10px] uppercase tracking-[.1em] theme-text-muted"
        >
          {{ g.label }}
        </div>
        <div v-for="e in g.entries" :key="e.id" class="group/row relative">
          <button
            data-test="run"
            type="button"
            class="group mx-1 block w-[calc(100%-8px)] rounded px-2 py-1.5 text-left hover:theme-bg-tertiary focus:theme-bg-tertiary focus:outline-none"
            :title="e.code"
            @click="emit('load', e.code)"
            @keydown="onKeydown($event, e.code)"
          >
            <span class="flex items-center gap-1.5 font-mono text-[11.5px] theme-text-primary">
              <span
                class="h-1.5 w-1.5 flex-none rounded-full"
                :class="e.source.kind === 'assistant' ? 'theme-query-bg' : 'theme-accent-bg'"
              ></span>
              <span class="min-w-0 truncate">{{ firstLine(e.code) }}</span>
              <span
                v-if="e.source.kind === 'assistant'"
                class="flex-none text-[9px] uppercase tracking-[.06em] theme-query"
                >assistant</span
              >
              <span
                class="ml-auto flex-none text-[10px] theme-text-muted group-hover:hidden group-focus:hidden"
                >{{ timeLabel(e.timestamp) }}</span
              >
              <span
                class="ml-auto hidden flex-none items-center gap-1 rounded px-1.5 text-[10px] theme-bg-hover theme-text-primary group-hover:flex group-focus:flex"
                >Load <kbd class="font-mono theme-text-muted">↵</kbd></span
              >
            </span>
            <span
              v-if="line(e)"
              data-test="run-line"
              class="mt-0.5 block truncate pl-3 text-[10.5px]"
              :class="
                e.summary?.status === 'error' ? 'text-[var(--warning-color)]' : 'theme-text-muted'
              "
              >{{ line(e) }}</span
            >
          </button>
          <button
            data-test="run-snippet"
            type="button"
            class="absolute right-[70px] top-1.5 hidden h-[18px] items-center rounded px-1.5 text-[10px] theme-bg-hover theme-accent group-hover/row:flex group-focus-within/row:flex"
            title="Save this run as a snippet"
            @click.stop="emit('snippet', e.code)"
          >
            Snippet
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

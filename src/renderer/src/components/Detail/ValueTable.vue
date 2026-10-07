<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Search, ChevronDown } from 'lucide-vue-next'
import type { ValueNode } from '@shared/types'
import { toRows } from '../../utils/valueTree'
import QueryTable from '../Editor/QueryTable.vue'
import BaseModal from '../UI/BaseModal.vue'

// A list of rows (models, or arrays/objects with the same keys) as a table, with a filter on
// every cell and a picker for the columns shown
const props = defineProps<{ node: ValueNode }>()
const rows = computed(() => toRows(props.node))
const columns = computed(() => {
  const keys = new Set<string>()
  for (const r of rows.value) for (const k of Object.keys(r)) keys.add(k)
  return [...keys]
})

const filter = ref('')
const hidden = ref<Set<string>>(new Set())
watch(columns, () => (hidden.value = new Set()))
const shownColumns = computed(() => columns.value.filter((c) => !hidden.value.has(c)))

const cell = (v: unknown) =>
  v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
const visible = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const matching = q
    ? rows.value.filter((r) => Object.values(r).some((v) => cell(v).toLowerCase().includes(q)))
    : rows.value
  return matching.map((r) => Object.fromEntries(shownColumns.value.map((c) => [c, r[c]])))
})

const pickerOpen = ref(false)
const pickerButton = ref<HTMLElement | null>(null)
// One column always stays: the last shown one cannot be unchecked
const isLastShown = (name: string): boolean =>
  !hidden.value.has(name) && shownColumns.value.length === 1
function toggleColumn(name: string): void {
  if (isLastShown(name)) return
  const next = new Set(hidden.value)
  if (next.has(name)) next.delete(name)
  else next.add(name)
  hidden.value = next
}

async function copy(format: 'csv' | 'json'): Promise<void> {
  const text =
    format === 'json'
      ? JSON.stringify(visible.value, null, 2)
      : [
          shownColumns.value.join(','),
          ...visible.value.map((r) =>
            Object.values(r)
              .map((v) => JSON.stringify(v ?? ''))
              .join(',')
          )
        ].join('\n')
  await navigator.clipboard.writeText(text)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex flex-none items-center gap-2 border-b theme-border px-3 py-1.5 text-[11px]">
      <label
        class="flex h-6 items-center gap-1.5 rounded border theme-edge focus-within:theme-edge-focus px-2 theme-bg-primary theme-text-muted focus-within:border-[var(--accent-color)]"
      >
        <Search class="h-3 w-3 flex-none" />
        <input
          v-model="filter"
          data-test="filter-rows"
          type="text"
          placeholder="Filter rows…"
          class="input-bare w-36 theme-text-primary placeholder:theme-text-muted focus:outline-none"
        />
      </label>
      <button
        ref="pickerButton"
        data-test="columns-button"
        type="button"
        class="flex h-6 items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        :aria-expanded="pickerOpen"
        @click="pickerOpen = true"
      >
        Columns
        <span class="theme-text-secondary">{{ shownColumns.length }} of {{ columns.length }}</span>
        <ChevronDown class="h-3 w-3" />
      </button>
    </div>
    <div class="min-h-0 flex-1">
      <QueryTable :data="visible" @copy="copy" />
    </div>

    <BaseModal
      v-if="pickerOpen"
      :open="pickerOpen"
      title="Columns"
      size="xs"
      :anchor-el="pickerButton"
      @close="pickerOpen = false"
    >
      <div class="max-h-72 overflow-auto p-1.5 text-xs">
        <label
          v-for="c in columns"
          :key="c"
          class="flex h-7 cursor-pointer items-center gap-2 rounded px-2.5 hover:theme-bg-hover"
        >
          <input
            :data-test="`column-${c}`"
            type="checkbox"
            class="accent-[var(--accent-color)]"
            :checked="!hidden.has(c)"
            :disabled="isLastShown(c)"
            @change="toggleColumn(c)"
          />
          <span
            class="min-w-0 truncate font-mono"
            :class="hidden.has(c) ? 'theme-text-muted' : 'theme-text-primary'"
            >{{ c }}</span
          >
        </label>
      </div>
    </BaseModal>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useDatabaseStore } from '../../stores/databaseStore'
import type { FilterOperator } from '@shared/types'

// The active table's filters as chips, and the row that adds one
const databaseStore = useDatabaseStore()
const OPERATORS: { value: FilterOperator; label: string }[] = [
  { value: '=', label: '=' },
  { value: '!=', label: '≠' },
  { value: 'like', label: 'like' },
  { value: '>', label: '>' },
  { value: '<', label: '<' },
  { value: '>=', label: '≥' },
  { value: '<=', label: '≤' },
  { value: 'is null', label: 'is null' },
  { value: 'is not null', label: 'is not null' }
]
const NO_VALUE: FilterOperator[] = ['is null', 'is not null']
const label = (op: string) => OPERATORS.find((o) => o.value === op)?.label ?? op

const column = ref('')
const operator = ref<FilterOperator>('=')
const value = ref('')
const needsValue = computed(() => !NO_VALUE.includes(operator.value))
watch(
  () => databaseStore.columns,
  (cols) => {
    if (!cols.some((c) => c.name === column.value)) column.value = cols[0]?.name ?? ''
  },
  { immediate: true }
)

async function add() {
  if (!column.value) return
  if (needsValue.value && !value.value) return
  databaseStore.addFilter({
    column: column.value,
    operator: operator.value,
    value: needsValue.value ? value.value : undefined
  })
  value.value = ''
  await databaseStore.applyFilters()
}
async function remove(index: number) {
  databaseStore.removeFilter(index)
  await databaseStore.applyFilters()
}
</script>

<template>
  <div
    class="flex h-9 flex-none items-center gap-2 overflow-x-auto border-b theme-border px-3 font-mono text-[11px] theme-bg-secondary"
  >
    <span
      v-for="(f, i) in databaseStore.filters"
      :key="i"
      data-test="filter-chip"
      class="flex h-5 flex-none items-center gap-1.5 rounded px-2 theme-bg-tertiary theme-text-primary"
    >
      {{ f.column }} <span class="theme-text-muted">{{ label(f.operator) }}</span>
      <template v-if="f.value !== undefined">{{ f.value }}</template>
      <button
        data-test="remove-filter"
        type="button"
        class="theme-text-muted hover:theme-text-primary"
        :aria-label="`Remove filter on ${f.column}`"
        @click="remove(i)"
      >
        ×
      </button>
    </span>
    <span class="ml-1 flex flex-none items-center gap-1">
      <select
        v-model="column"
        data-test="add-column"
        class="input-bare h-5 rounded border theme-edge px-1.5 theme-bg-primary theme-text-secondary focus:theme-edge-focus"
      >
        <option v-for="c in databaseStore.columns" :key="c.name" :value="c.name">
          {{ c.name }}
        </option>
      </select>
      <select
        v-model="operator"
        data-test="add-operator"
        class="input-bare h-5 rounded border theme-edge px-1.5 theme-bg-primary theme-text-secondary focus:theme-edge-focus"
        @keydown.enter.prevent="add"
      >
        <option v-for="o in OPERATORS" :key="o.value" :value="o.value">{{ o.label }}</option>
      </select>
      <input
        v-if="needsValue"
        v-model="value"
        data-test="add-value"
        type="text"
        placeholder="Value…"
        class="input-bare h-5 w-32 rounded border theme-edge px-1.5 font-sans theme-bg-primary theme-text-primary placeholder:theme-text-muted focus:theme-edge-focus"
        @keydown.enter.prevent="add"
      />
      <button
        type="button"
        class="h-5 rounded px-1.5 font-sans theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        @click="add"
      >
        Add
      </button>
    </span>
    <button
      v-if="databaseStore.filters.length"
      data-test="clear-filters"
      type="button"
      class="ml-auto flex-none font-sans theme-text-muted hover:theme-text-primary"
      @click="databaseStore.clearFilters()"
    >
      Clear all
    </button>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { Search, RefreshCw, Pin, PinOff, Code2, Copy } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { formatCount } from '../../utils/formatCount'
import { splitMatches } from '../../utils/highlight'
import ContextMenu, { type ContextMenuItem } from '../UI/ContextMenu.vue'
import type { TableInfo } from '@shared/types'

// Pinned, recent and all tables with their sizes; a click opens the table's tab
const databaseStore = useDatabaseStore()
const query = ref('')
const filterInput = ref<HTMLInputElement | null>(null)

const byName = computed(() => new Map(databaseStore.tables.map((t) => [t.name, t])))
const matches = (name: string) => name.toLowerCase().includes(query.value.trim().toLowerCase())
const pinned = computed(() =>
  databaseStore.pinned
    .map((n) => byName.value.get(n))
    .filter((t): t is TableInfo => !!t && matches(t.name))
)
const recent = computed(() =>
  databaseStore.recent
    .filter((n) => !databaseStore.pinned.includes(n))
    .map((n) => byName.value.get(n))
    .filter((t): t is TableInfo => !!t && matches(t.name))
)
const all = computed(() => databaseStore.tables.filter((t) => matches(t.name)))
const sections = computed(() =>
  [
    { id: 'pinned', label: 'Pinned', tables: pinned.value },
    { id: 'recent', label: 'Recent', tables: recent.value },
    {
      id: 'all',
      label: query.value.trim()
        ? `All · ${all.value.length} of ${databaseStore.tables.length}`
        : `All · ${databaseStore.tables.length}`,
      tables: all.value
    }
  ].filter((s) => s.id === 'all' || s.tables.length > 0)
)

function hint(t: TableInfo): string {
  const refs = t.references ?? []
  if (refs.length === 0) return ''
  return refs.length === 1 ? `→ ${refs[0]}` : `→ ${refs.length} tables`
}

const menu = ref<{ x: number; y: number; table: string } | null>(null)
function openMenu(event: MouseEvent, table: string) {
  event.preventDefault()
  menu.value = { x: event.clientX, y: event.clientY, table }
}
const menuItems = computed<ContextMenuItem[]>(() => {
  const table = menu.value?.table ?? ''
  const isPinned = databaseStore.pinned.includes(table)
  return [
    {
      label: isPinned ? 'Unpin' : 'Pin',
      icon: isPinned ? PinOff : Pin,
      action: () => databaseStore.togglePin(table)
    },
    {
      label: 'Open in new SQL tab',
      icon: Code2,
      action: () => databaseStore.openSql(`select * from ${table} limit 50`)
    },
    { label: 'Copy name', icon: Copy, action: () => void navigator.clipboard.writeText(table) }
  ]
})

function focusFilter() {
  filterInput.value?.focus()
  filterInput.value?.select()
}
function onEscape() {
  if (query.value) query.value = ''
  else filterInput.value?.blur()
}
defineExpose({ focusFilter })
</script>

<template>
  <div class="flex h-full flex-col overflow-hidden theme-bg-secondary">
    <div class="flex-none border-b theme-border px-2.5 py-2">
      <label
        class="flex h-[26px] items-center gap-1.5 rounded border theme-edge focus-within:theme-edge-focus px-2 theme-bg-primary theme-text-muted focus-within:border-[var(--accent-color)]"
      >
        <Search class="h-3 w-3 flex-none" />
        <input
          ref="filterInput"
          v-model="query"
          data-test="filter-tables"
          type="text"
          :placeholder="`Filter ${databaseStore.tables.length} tables`"
          class="input-bare w-full text-xs theme-text-primary placeholder:theme-text-muted"
          @keydown.escape.prevent="onEscape"
        />
        <kbd class="font-mono text-[10px] theme-text-muted">⌘T</kbd>
      </label>
    </div>
    <div
      v-if="databaseStore.isLoadingTables"
      class="flex flex-1 items-center justify-center theme-text-muted"
    >
      <RefreshCw class="h-4 w-4 animate-spin" />
    </div>
    <div v-else class="min-h-0 flex-1 overflow-y-auto py-1 font-mono text-xs">
      <div v-for="section in sections" :key="section.id" data-test="section">
        <div
          class="px-3 pb-0.5 pt-2 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted"
        >
          {{ section.label }}
        </div>
        <div
          v-if="section.tables.length === 0"
          class="px-3 py-1 font-sans text-[11px] theme-text-muted"
        >
          {{ query ? 'No table matches' : 'No tables' }}
        </div>
        <button
          v-for="t in section.tables"
          :key="`${section.id}-${t.name}`"
          data-test="table-row"
          :data-table="t.name"
          type="button"
          class="flex h-[26px] w-full items-center gap-2 px-3 text-left"
          :class="
            databaseStore.selectedTable === t.name
              ? 'theme-bg-tertiary theme-text-primary shadow-[inset_2px_0_0_var(--accent-color)]'
              : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="databaseStore.openTable(t.name)"
          @contextmenu="openMenu($event, t.name)"
        >
          <span class="truncate" data-test="table-name"
            ><template v-for="(part, k) in splitMatches(t.name, query.trim())" :key="k"
              ><span v-if="part.hit" class="table-match">{{ part.text }}</span
              ><template v-else>{{ part.text }}</template></template
            ></span
          >
          <span
            v-if="hint(t)"
            class="truncate text-[11px] theme-text-muted"
            :title="(t.references ?? []).join(', ')"
            >{{ hint(t) }}</span
          >
          <span class="ml-auto flex-none text-[11px] theme-text-muted">{{
            formatCount(t.rowCount)
          }}</span>
        </button>
      </div>
      <div
        v-if="databaseStore.pinned.length === 0 && !query"
        class="px-3 py-2 font-sans text-[11px] theme-text-muted"
      >
        Pin a table to keep it on top
      </div>
    </div>
    <ContextMenu
      :show="menu !== null"
      :x="menu?.x ?? 0"
      :y="menu?.y ?? 0"
      :items="menuItems"
      @close="menu = null"
    />
  </div>
</template>

<style scoped>
/* The characters the filter matched, as the board colours them: accent, a little heavier */
.table-match {
  color: var(--accent-color);
  font-weight: 500;
}
</style>

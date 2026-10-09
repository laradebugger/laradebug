<script setup lang="ts">
import { Plus, Filter, Code2, Loader2 } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import FilterBar from './FilterBar.vue'

// The table tab's toolbar: the table and its size, the edit actions, Commit, Filters, SQL
const databaseStore = useDatabaseStore()
</script>

<template>
  <div
    data-test="toolbar"
    class="flex h-[34px] flex-none items-center gap-1.5 border-b theme-border px-3 text-xs theme-bg-primary"
  >
    <span class="font-medium theme-text-primary">{{ databaseStore.selectedTable }}</span>
    <span class="font-mono text-[11px] theme-text-muted">
      {{ databaseStore.totalRows.toLocaleString('en-US') }} rows<template
        v-if="databaseStore.lastExecutionTime"
      >
        · {{ databaseStore.lastExecutionTime }} ms</template
      >
    </span>
    <span class="mx-1 h-3.5 w-px theme-border-bg" />
    <template v-if="databaseStore.isEditable">
      <button
        data-test="insert"
        type="button"
        class="btn-quiet tb-btn"
        title="Insert a row"
        @click="databaseStore.insertNewRow()"
      >
        <Plus class="h-3 w-3" /> Insert
      </button>
      <button
        data-test="duplicate"
        type="button"
        class="btn-quiet tb-btn"
        :disabled="databaseStore.selectedRowKeys.length !== 1"
        title="Duplicate the selected row"
        @click="databaseStore.duplicateRow(databaseStore.selectedRowKeys[0])"
      >
        Duplicate <kbd>⌘D</kbd>
      </button>
      <button
        data-test="delete"
        type="button"
        class="btn-quiet tb-btn"
        :disabled="databaseStore.selectedRowKeys.length === 0"
        title="Mark the selected rows for deletion"
        @click="databaseStore.markForDeletion()"
      >
        Delete <kbd>⌫</kbd>
      </button>
      <template v-if="databaseStore.hasPendingChanges">
        <span class="mx-1 h-3.5 w-px theme-border-bg" />
        <button
          data-test="discard"
          type="button"
          class="btn-quiet tb-btn"
          @click="databaseStore.discardAllChanges()"
        >
          Discard <kbd>⌘Z</kbd>
        </button>
        <button
          data-test="commit"
          type="button"
          class="btn-primary flex h-6 items-center gap-1.5 rounded px-2.5 font-semibold"
          :style="{ color: 'var(--accent-text)' }"
          :disabled="databaseStore.isCommitting"
          @click="databaseStore.commitChanges()"
        >
          <Loader2 v-if="databaseStore.isCommitting" class="h-3 w-3 animate-spin" />
          Commit {{ databaseStore.pendingChangeCount }} <kbd class="opacity-60">⌘S</kbd>
        </button>
      </template>
    </template>
    <span
      v-else
      class="rounded px-1.5 text-[10px] uppercase tracking-[.06em] theme-bg-tertiary theme-text-muted"
      >read-only</span
    >
    <span class="ml-auto" />
    <button
      data-test="filters"
      type="button"
      class="btn-quiet tb-btn"
      :class="{ 'tb-on': databaseStore.showFilters || databaseStore.filters.length }"
      @click="databaseStore.toggleFilters()"
    >
      <Filter class="h-3 w-3" /> Filters
      <span v-if="databaseStore.filters.length" data-test="filter-count">{{
        databaseStore.filters.length
      }}</span>
    </button>
    <button
      data-test="open-sql"
      type="button"
      class="btn-quiet tb-btn"
      title="This query in a SQL tab"
      @click="databaseStore.openSql(databaseStore.lastSql)"
    >
      <Code2 class="h-3 w-3" /> SQL
    </button>
  </div>
  <FilterBar v-if="databaseStore.showFilters" />
</template>

<style scoped>
.tb-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 24px;
  padding: 0 8px;
  border-radius: 5px;
  color: var(--text-secondary);
  white-space: nowrap;
}
.tb-btn:hover:not(:disabled) {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.tb-btn:disabled {
  opacity: 0.4;
}
.tb-btn kbd {
  font-family: 'Geist Mono', ui-monospace, monospace;
  font-size: 10px;
  color: var(--text-muted);
}
.tb-on {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  color: var(--accent-color);
}
</style>

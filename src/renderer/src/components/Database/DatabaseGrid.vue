<script setup lang="ts">
import { ChevronUp, ChevronDown, RefreshCw, Table2 } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'

const databaseStore = useDatabaseStore()

function handleSort(column: string) {
  databaseStore.setSort(column)
}

function formatValue(value: unknown): string {
  if (value === null) return 'NULL'
  if (value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function isNull(value: unknown): boolean {
  return value === null
}
</script>

<template>
  <div class="flex-1 overflow-auto">
    <!-- Loading state -->
    <div
      v-if="databaseStore.isLoadingData || databaseStore.isExecutingQuery"
      class="h-full flex items-center justify-center theme-text-muted"
    >
      <RefreshCw class="w-5 h-5 animate-spin" />
    </div>

    <!-- No table selected -->
    <div
      v-else-if="!databaseStore.selectedTable && !databaseStore.rawSqlMode"
      class="h-full flex flex-col items-center justify-center theme-text-muted p-8"
    >
      <Table2 class="w-8 h-8 mb-3 opacity-40" />
      <p class="text-sm">Select a table to view data</p>
      <p class="text-xs opacity-60 mt-1">Or use raw SQL mode to run queries</p>
    </div>

    <!-- No results -->
    <div
      v-else-if="databaseStore.rows.length === 0"
      class="h-full flex items-center justify-center theme-text-muted"
    >
      <p class="text-sm">No data found</p>
    </div>

    <!-- Data table -->
    <table v-else class="w-full text-xs border-collapse">
      <thead class="sticky top-0 z-10">
        <tr class="theme-bg-primary">
          <th
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-2 text-left font-medium theme-text-muted border-b theme-border cursor-pointer hover:theme-bg-hover select-none"
            @click="handleSort(col.name)"
          >
            <div class="flex items-center gap-1">
              <span>{{ col.name }}</span>
              <span class="text-[9px] opacity-50">({{ col.type }})</span>
              <template v-if="databaseStore.orderBy === col.name">
                <ChevronUp
                  v-if="databaseStore.orderDir === 'asc'"
                  class="w-3 h-3 theme-text-primary"
                />
                <ChevronDown v-else class="w-3 h-3 theme-text-primary" />
              </template>
            </div>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="(row, rowIndex) in databaseStore.rows"
          :key="rowIndex"
          class="border-b theme-border hover:theme-bg-hover"
        >
          <td
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-1.5 theme-text-primary max-w-[300px] truncate"
            :class="{ 'italic opacity-50': isNull(row[col.name]) }"
            :title="formatValue(row[col.name])"
          >
            {{ formatValue(row[col.name]) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
table {
  font-family: 'Geist Mono', ui-monospace, monospace;
}
</style>

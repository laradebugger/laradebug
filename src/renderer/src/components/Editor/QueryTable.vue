<script setup lang="ts">
import { computed } from 'vue'

const props = defineProps<{
  data: Record<string, unknown>[]
}>()

const emit = defineEmits<{
  (e: 'copy', format: 'csv' | 'json'): void
}>()

const columns = computed(() => {
  if (props.data.length === 0) return []
  // Get all unique keys from all rows
  const keys = new Set<string>()
  for (const row of props.data) {
    for (const key of Object.keys(row)) {
      keys.add(key)
    }
  }
  return Array.from(keys)
})

function formatValue(value: unknown): string {
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function copyAsCSV() {
  const header = columns.value.join(',')
  const rows = props.data.map(row =>
    columns.value.map(col => {
      const val = formatValue(row[col])
      // Escape quotes and wrap in quotes if contains comma
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`
      }
      return val
    }).join(',')
  )
  const csv = [header, ...rows].join('\n')
  navigator.clipboard.writeText(csv)
  emit('copy', 'csv')
}

function copyAsJSON() {
  navigator.clipboard.writeText(JSON.stringify(props.data, null, 2))
  emit('copy', 'json')
}
</script>

<template>
  <div class="query-table-container">
    <div class="table-actions">
      <span class="row-count">{{ data.length }} row{{ data.length !== 1 ? 's' : '' }}</span>
      <div class="action-buttons">
        <button class="btn-sm" @click="copyAsCSV" title="Copy as CSV">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2z"/>
          </svg>
          CSV
        </button>
        <button class="btn-sm" @click="copyAsJSON" title="Copy as JSON">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2z"/>
          </svg>
          JSON
        </button>
      </div>
    </div>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th class="row-num">#</th>
            <th v-for="col in columns" :key="col">{{ col }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, idx) in data" :key="idx">
            <td class="row-num">{{ idx + 1 }}</td>
            <td v-for="col in columns" :key="col" :title="formatValue(row[col])">
              {{ formatValue(row[col]) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.query-table-container {
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  overflow: hidden;
}

.table-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 10px;
  background: var(--bg-tertiary);
  border-bottom: 1px solid var(--border-color);
}

.row-count {
  font-size: 11px;
  color: var(--text-muted);
}

.action-buttons {
  display: flex;
  gap: 6px;
}

.btn-sm {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  font-size: 11px;
  background: var(--bg-secondary);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.btn-sm:hover {
  background: var(--bg-primary);
  color: var(--text-primary);
  border-color: var(--accent-color);
}

.table-scroll {
  overflow-x: auto;
  max-height: 300px;
  overflow-y: auto;
}

table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-family: var(--font-mono);
}

thead {
  position: sticky;
  top: 0;
  background: var(--bg-secondary);
  z-index: 1;
}

th {
  padding: 6px 10px;
  text-align: left;
  font-weight: 600;
  color: var(--text-primary);
  border-bottom: 1px solid var(--border-color);
  white-space: nowrap;
}

td {
  padding: 5px 10px;
  color: var(--text-secondary);
  border-bottom: 1px solid var(--border-color);
  max-width: 250px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

tr:hover td {
  background: var(--bg-tertiary);
}

.row-num {
  width: 40px;
  color: var(--text-muted);
  text-align: center;
  background: var(--bg-secondary);
}

tbody .row-num {
  font-size: 10px;
}
</style>

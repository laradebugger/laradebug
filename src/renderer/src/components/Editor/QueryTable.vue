<script setup lang="ts">
import { computed } from 'vue'
import { Download, Copy } from 'lucide-vue-next'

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

function generateCSV(): string {
  const header = columns.value.join(',')
  const rows = props.data.map((row) =>
    columns.value
      .map((col) => {
        const val = formatValue(row[col])
        // Escape quotes and wrap in quotes if contains comma
        if (val.includes(',') || val.includes('"') || val.includes('\n')) {
          return `"${val.replace(/"/g, '""')}"`
        }
        return val
      })
      .join(',')
  )
  return [header, ...rows].join('\n')
}

async function saveAsCSV() {
  const csv = generateCSV()
  const result = await window.electronAPI.saveFile({
    title: 'Save as CSV',
    defaultPath: 'export.csv',
    filters: [{ name: 'CSV Files', extensions: ['csv'] }],
    content: csv
  })
  if (result.success) {
    emit('copy', 'csv')
  }
}

async function saveAsJSON() {
  const json = JSON.stringify(props.data, null, 2)
  const result = await window.electronAPI.saveFile({
    title: 'Save as JSON',
    defaultPath: 'export.json',
    filters: [{ name: 'JSON Files', extensions: ['json'] }],
    content: json
  })
  if (result.success) {
    emit('copy', 'json')
  }
}

function copyToClipboard() {
  const json = JSON.stringify(props.data, null, 2)
  navigator.clipboard.writeText(json)
}
</script>

<template>
  <div class="query-table-container">
    <div class="table-actions">
      <span class="row-count">{{ data.length }} row{{ data.length !== 1 ? 's' : '' }}</span>
      <div class="action-buttons">
        <button class="btn-quiet btn-sm" @click="copyToClipboard" title="Copy to clipboard">
          <Copy class="w-3 h-3" />
        </button>
        <button class="btn-quiet btn-sm" @click="saveAsCSV" title="Save as CSV">
          <Download class="w-3 h-3" />
          CSV
        </button>
        <button class="btn-quiet btn-sm" @click="saveAsJSON" title="Save as JSON">
          <Download class="w-3 h-3" />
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

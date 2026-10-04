<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronUp, ChevronDown, RefreshCw, ArrowUpRight, Maximize2 } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import CellEditor from './CellEditor.vue'
import JsonEditorModal from './JsonEditorModal.vue'
import { parseColumnType } from '../../utils/parseColumnType'
import type { ParsedColumnType } from '@shared/types'

const databaseStore = useDatabaseStore()
const gridContainer = ref<HTMLDivElement | null>(null)

// JSON modal state
const showJsonModal = ref(false)
const jsonModalValue = ref('')

// Build parsed type map from columns + driver
const parsedTypes = computed(() => {
  const map = new Map<string, ParsedColumnType>()
  const driver = databaseStore.connectionInfo?.driver
  for (const col of databaseStore.columns) {
    map.set(col.name, parseColumnType(col.type, driver))
  }
  return map
})

function getParsedType(column: string): ParsedColumnType {
  return parsedTypes.value.get(column) ?? { category: 'unknown', raw: '' }
}

function getColumnNullable(column: string): boolean {
  const col = databaseStore.columns.find((c) => c.name === column)
  return col?.nullable ?? false
}

// Track which column is nullable for showing NULL toggle in edit mode
const editingColumnNullable = computed(() => {
  if (!databaseStore.editingCell) return false
  return getColumnNullable(databaseStore.editingCell.column)
})

const editingIsNull = computed(() => {
  if (!databaseStore.editingCell) return false
  const { rowKey, column } = databaseStore.editingCell
  return databaseStore.getCellDisplayValue(rowKey, column) === null
})

function handleSort(column: string) {
  databaseStore.setSort(column)
}

function formatValue(value: unknown): string {
  if (value === null) return 'NULL'
  if (value === undefined) return ''
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

function formatCellValue(rowKey: string, column: string): string {
  const value = databaseStore.getCellDisplayValue(rowKey, column)
  return formatValue(value)
}

function isCellNull(rowKey: string, column: string): boolean {
  return databaseStore.getCellDisplayValue(rowKey, column) === null
}

function getRowKey(row: Record<string, unknown>): string {
  return databaseStore.getRowKey(row)
}

function isRowSelected(rowKey: string): boolean {
  return databaseStore.selectedRowKeys.includes(rowKey)
}

function isRowDeleted(rowKey: string): boolean {
  return databaseStore.pendingDeletes.has(rowKey)
}

function hasCellEdit(rowKey: string, column: string): boolean {
  return databaseStore.pendingUpdates.get(rowKey)?.edits[column] !== undefined
}

function isEditingCell(rowKey: string, column: string): boolean {
  return databaseStore.editingCell?.rowKey === rowKey && databaseStore.editingCell?.column === column
}

function handleRowClick(rowKey: string, event: MouseEvent) {
  databaseStore.selectRow(rowKey, {
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
    shiftKey: event.shiftKey
  })
}

function handleCellDblClick(rowKey: string, column: string) {
  if (!databaseStore.isEditable) return
  databaseStore.startEditing(rowKey, column)
}

function handleSetNull() {
  if (!databaseStore.editingCell) return
  const { rowKey, column } = databaseStore.editingCell
  databaseStore.cancelEdit()
  databaseStore.setCellNull(rowKey, column)
}

function handleOpenJsonModal() {
  jsonModalValue.value = databaseStore.editingValue
  showJsonModal.value = true
}

function handleJsonApply(value: string) {
  databaseStore.editingValue = value
  databaseStore.confirmEdit()
}

function isForeignKey(columnName: string): boolean {
  return databaseStore.foreignKeys.has(columnName)
}

function isJumpedTo(rowKey: string): boolean {
  return databaseStore.jumpedToRowKey === rowKey
}

function handleFkClick(event: MouseEvent, rowKey: string, columnName: string) {
  event.stopPropagation()
  const value = databaseStore.getCellDisplayValue(rowKey, columnName)
  databaseStore.navigateToForeignKey(columnName, value)
}

function handleInspectClick(event: MouseEvent, rowKey: string) {
  event.stopPropagation()
  databaseStore.openInspector(rowKey)
}

function moveToNextCell(currentKey: string, currentColumn: string) {
  databaseStore.confirmEdit()
  const cols = databaseStore.columns
  const colIdx = cols.findIndex((c) => c.name === currentColumn)

  if (colIdx < cols.length - 1) {
    databaseStore.startEditing(currentKey, cols[colIdx + 1].name)
  } else {
    const allKeys = databaseStore.rows.map((r) => getRowKey(r))
    const rowIdx = allKeys.indexOf(currentKey)
    if (rowIdx < allKeys.length - 1) {
      databaseStore.startEditing(allKeys[rowIdx + 1], cols[0].name)
    }
  }
}

function moveToPrevCell(currentKey: string, currentColumn: string) {
  databaseStore.confirmEdit()
  const cols = databaseStore.columns
  const colIdx = cols.findIndex((c) => c.name === currentColumn)

  if (colIdx > 0) {
    databaseStore.startEditing(currentKey, cols[colIdx - 1].name)
  } else {
    const allKeys = databaseStore.rows.map((r) => getRowKey(r))
    const rowIdx = allKeys.indexOf(currentKey)
    if (rowIdx > 0) {
      databaseStore.startEditing(allKeys[rowIdx - 1], cols[cols.length - 1].name)
    }
  }
}

function handleKeydown(event: KeyboardEvent) {
  const isMeta = event.metaKey || event.ctrlKey

  if (isMeta && event.key === 's') {
    event.preventDefault()
    if (databaseStore.hasPendingChanges) databaseStore.commitChanges()
    return
  }

  if (isMeta && event.key === 'z') {
    event.preventDefault()
    if (databaseStore.hasPendingChanges) databaseStore.discardAllChanges()
    return
  }

  if (isMeta && event.key === 'a') {
    event.preventDefault()
    databaseStore.selectAll()
    return
  }

  if (isMeta && event.key === 'd') {
    event.preventDefault()
    if (databaseStore.selectedRowKeys.length === 1) {
      databaseStore.duplicateRow(databaseStore.selectedRowKeys[0])
    }
    return
  }

  if ((event.key === 'Delete' || event.key === 'Backspace') && !databaseStore.editingCell) {
    event.preventDefault()
    if (databaseStore.selectedRowKeys.length > 0) databaseStore.markForDeletion()
    return
  }

  if (event.key === 'Escape') {
    if (databaseStore.editingCell) {
      databaseStore.cancelEdit()
    } else {
      databaseStore.clearSelection()
    }
    return
  }

  if (event.key === 'Enter' && !databaseStore.editingCell) {
    event.preventDefault()
    if (databaseStore.selectedRowKeys.length === 1) {
      databaseStore.openInspector(databaseStore.selectedRowKeys[0])
    }
    return
  }

  if (!databaseStore.editingCell && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
    event.preventDefault()
    const allKeys = databaseStore.rows.map((r) => getRowKey(r))
    if (allKeys.length === 0) return

    const currentKey = databaseStore.selectedRowKeys[databaseStore.selectedRowKeys.length - 1]
    const currentIdx = currentKey ? allKeys.indexOf(currentKey) : -1

    let nextIdx: number
    if (event.key === 'ArrowUp') {
      nextIdx = currentIdx <= 0 ? 0 : currentIdx - 1
    } else {
      nextIdx = currentIdx >= allKeys.length - 1 ? allKeys.length - 1 : currentIdx + 1
    }

    if (nextIdx >= 0 && nextIdx < allKeys.length) {
      databaseStore.selectRow(allKeys[nextIdx], {
        metaKey: false,
        ctrlKey: false,
        shiftKey: event.shiftKey
      })
    }
    return
  }
}

</script>

<template>
  <div
    ref="gridContainer"
    class="flex-1 overflow-auto outline-none select-none"
    tabindex="0"
    @keydown="handleKeydown"
  >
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
      <p class="text-sm">Select a table to view data</p>
      <p class="text-xs opacity-60 mt-1">Or use raw SQL mode to run queries</p>
    </div>

    <!-- No results -->
    <div
      v-else-if="databaseStore.rows.length === 0 && databaseStore.pendingInserts.size === 0"
      class="h-full flex items-center justify-center theme-text-muted"
    >
      <p class="text-sm">No data found</p>
    </div>

    <!-- Data table -->
    <table v-else class="w-full text-xs border-collapse">
      <thead class="sticky top-0 z-10">
        <tr class="theme-bg-secondary">
          <th
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-2 text-left font-medium theme-text-muted border-b theme-border cursor-pointer hover:theme-bg-hover"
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
        <!-- Existing rows -->
        <tr
          v-for="row in databaseStore.rows"
          :key="getRowKey(row)"
          class="group/row border-b theme-border cursor-pointer transition-colors"
          :class="{
            'row-deleted': isRowDeleted(getRowKey(row)),
            'row-jumped-to': isJumpedTo(getRowKey(row)),
            'row-selected': isRowSelected(getRowKey(row)) && !isRowDeleted(getRowKey(row)) && !isJumpedTo(getRowKey(row)),
            'hover:theme-bg-hover': !isRowSelected(getRowKey(row)) && !isRowDeleted(getRowKey(row)) && !isJumpedTo(getRowKey(row))
          }"
          @click="handleRowClick(getRowKey(row), $event)"
        >
          <td
            v-for="(col, colIdx) in databaseStore.columns"
            :key="col.name"
            class="px-3 py-1.5 max-w-[300px] relative"
            :class="{
              'cell-edited': hasCellEdit(getRowKey(row), col.name),
              'line-through opacity-40': isRowDeleted(getRowKey(row))
            }"
            :title="formatCellValue(getRowKey(row), col.name)"
            @dblclick.stop="handleCellDblClick(getRowKey(row), col.name)"
          >
            <!-- Inspector trigger (first column only, on row hover) -->
            <button
              v-if="colIdx === 0 && !isEditingCell(getRowKey(row), col.name)"
              class="inspect-btn opacity-0 group-hover/row:opacity-100 absolute left-1.5 top-1/2 -translate-y-1/2 z-10 w-5 h-5 flex items-center justify-center rounded bg-zinc-800/90 border theme-border hover:bg-purple-600/70 transition-all"
              :title="'Inspect row (Enter)'"
              @click="handleInspectClick($event, getRowKey(row))"
              @dblclick.stop
            >
              <Maximize2 class="w-3 h-3 text-zinc-300" />
            </button>
            <!-- Editing mode -->
            <CellEditor
              v-if="isEditingCell(getRowKey(row), col.name)"
              :parsed-type="getParsedType(col.name)"
              v-model="databaseStore.editingValue"
              :is-null="editingIsNull"
              :nullable="editingColumnNullable"
              @confirm="databaseStore.confirmEdit()"
              @cancel="databaseStore.cancelEdit()"
              @tab-next="moveToNextCell(getRowKey(row), col.name)"
              @tab-prev="moveToPrevCell(getRowKey(row), col.name)"
              @set-null="handleSetNull()"
              @open-json-modal="handleOpenJsonModal()"
            />
            <!-- Display mode -->
            <div
              v-else
              class="flex items-center gap-1 group/fk"
            >
              <span
                class="truncate"
                :class="{
                  'italic opacity-50': isCellNull(getRowKey(row), col.name),
                  'theme-text-primary': !isCellNull(getRowKey(row), col.name)
                }"
              >
                {{ formatCellValue(getRowKey(row), col.name) }}
              </span>
              <button
                v-if="isForeignKey(col.name) && !isCellNull(getRowKey(row), col.name)"
                class="fk-arrow opacity-0 group-hover/fk:opacity-100 flex-shrink-0 p-0.5 rounded hover:bg-blue-500/20 transition-all"
                :title="`Go to ${databaseStore.foreignKeys.get(col.name)?.referencedTable} record`"
                @click="handleFkClick($event, getRowKey(row), col.name)"
                @dblclick.stop
              >
                <ArrowUpRight class="w-3 h-3 text-blue-400" />
              </button>
            </div>
          </td>
        </tr>

        <!-- Pending insert rows -->
        <tr
          v-for="[tempId, insert] in databaseStore.pendingInserts"
          :key="tempId"
          class="border-b theme-border cursor-pointer transition-colors row-inserted"
          @click="
            databaseStore.selectRow(tempId, {
              metaKey: $event.metaKey,
              ctrlKey: $event.ctrlKey,
              shiftKey: $event.shiftKey
            })
          "
        >
          <td
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-1.5 max-w-[300px]"
            @dblclick.stop="handleCellDblClick(tempId, col.name)"
          >
            <!-- Editing mode for insert row -->
            <CellEditor
              v-if="isEditingCell(tempId, col.name)"
              :parsed-type="getParsedType(col.name)"
              v-model="databaseStore.editingValue"
              :is-null="editingIsNull"
              :nullable="editingColumnNullable"
              @confirm="databaseStore.confirmEdit()"
              @cancel="databaseStore.cancelEdit()"
              @tab-next="moveToNextCell(tempId, col.name)"
              @tab-prev="moveToPrevCell(tempId, col.name)"
              @set-null="handleSetNull()"
              @open-json-modal="handleOpenJsonModal()"
            />
            <!-- Display mode for insert row -->
            <span
              v-else
              class="truncate block"
              :class="{
                'italic opacity-50': insert.values[col.name] === null,
                'theme-text-primary': insert.values[col.name] !== null
              }"
            >
              {{ formatValue(insert.values[col.name]) }}
            </span>
          </td>
        </tr>
      </tbody>
    </table>

    <!-- JSON Editor Modal -->
    <JsonEditorModal
      :show="showJsonModal"
      :model-value="jsonModalValue"
      @close="showJsonModal = false"
      @apply="handleJsonApply"
    />
  </div>
</template>

<style scoped>
table {
  font-family: 'Geist Mono', ui-monospace, monospace;
}

/* Row state colors */
.row-selected {
  background: rgba(251, 191, 36, 0.15); /* amber-400 at 15% */
  border-left: 2px solid var(--accent-color, #fbbf24);
}

.row-deleted {
  background: rgba(239, 68, 68, 0.18); /* red-500 at 18% */
  border-left: 2px solid rgb(239, 68, 68);
}

.row-inserted {
  background: rgba(34, 197, 94, 0.15); /* green-500 at 15% */
  border-left: 2px solid rgb(34, 197, 94);
}

/* Edited cell indicator */
.cell-edited {
  border-left: 2px solid rgb(96, 165, 250); /* blue-400 */
}

/* Jumped-to row highlight (FK navigation) */
.row-jumped-to {
  background: rgba(59, 130, 246, 0.18);
  border-left: 2px solid rgb(59, 130, 246);
  animation: jump-fade 3s ease-out forwards;
}

@keyframes jump-fade {
  0% { background: rgba(59, 130, 246, 0.25); }
  70% { background: rgba(59, 130, 246, 0.18); }
  100% { background: transparent; border-left-color: transparent; }
}

/* FK navigation arrow */
.fk-arrow {
  cursor: pointer;
}

</style>

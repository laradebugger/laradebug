<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronUp, ChevronDown, RefreshCw } from 'lucide-vue-next'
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
  return (
    databaseStore.editingCell?.rowKey === rowKey && databaseStore.editingCell?.column === column
  )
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

// The referenced row's label, when the page's labels have landed
function fkLabel(rowKey: string, column: string): string | undefined {
  const v = databaseStore.getCellDisplayValue(rowKey, column)
  if (v === null || v === undefined) return undefined
  return databaseStore.tableTab?.fkLabels[column]?.[String(v)]
}

// Values coloured as the ledger colours them: strings green, numbers orange, null muted
function cellClass(rowKey: string, column: string): string {
  const v = databaseStore.getCellDisplayValue(rowKey, column)
  if (v === null || v === undefined) return 'italic opacity-50'
  if (typeof v === 'number' || typeof v === 'bigint') return 'pv-num'
  if (typeof v === 'boolean') return 'pv-kw'
  const category = getParsedType(column).category
  if (category === 'integer' || category === 'decimal') return 'pv-num'
  // Timestamps are grey on the board, not string-green
  if (category === 'date' || category === 'datetime' || category === 'time')
    return 'theme-text-secondary'
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?/.test(v))
    return 'theme-text-secondary'
  if (typeof v === 'string' && !/^-?\d+(\.\d+)?$/.test(v)) return 'pv-str'
  return 'theme-text-primary'
}

function isRowEdited(rowKey: string): boolean {
  return databaseStore.pendingUpdates.has(rowKey)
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
          <th v-if="databaseStore.tableTab" class="w-9 border-b theme-border" />
          <th
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-2 text-left font-medium theme-text-muted border-b theme-border cursor-pointer hover:theme-bg-hover"
            :title="col.type"
            @click="handleSort(col.name)"
          >
            <div class="flex items-center gap-1.5">
              <span>{{ col.name }}</span>
              <span v-if="isForeignKey(col.name)" class="font-normal theme-text-muted"
                >→ {{ databaseStore.foreignKeys.get(col.name)?.referencedTable }}</span
              >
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
            'row-edited': isRowEdited(getRowKey(row)) && !isRowDeleted(getRowKey(row)),
            'row-jumped-to': isJumpedTo(getRowKey(row)),
            'row-selected':
              isRowSelected(getRowKey(row)) &&
              !isRowDeleted(getRowKey(row)) &&
              !isJumpedTo(getRowKey(row)),
            'hover:theme-bg-hover':
              !isRowSelected(getRowKey(row)) &&
              !isRowDeleted(getRowKey(row)) &&
              !isJumpedTo(getRowKey(row))
          }"
          @click="handleRowClick(getRowKey(row), $event)"
        >
          <!-- The marker: ✕ marked for deletion, ● edited, else the inspector on hover -->
          <td
            v-if="databaseStore.tableTab"
            data-test="row-marker"
            class="w-9 px-0 text-center font-mono text-[11px]"
            @dblclick.stop
          >
            <span v-if="isRowDeleted(getRowKey(row))" class="text-[var(--error-color)]">✕</span>
            <span v-else-if="isRowEdited(getRowKey(row))" class="theme-accent">●</span>
            <button
              v-else
              type="button"
              class="btn-quiet opacity-0 group-hover/row:opacity-100"
              title="Inspect row (Enter)"
              @click="handleInspectClick($event, getRowKey(row))"
            >
              ▸
            </button>
          </td>
          <td
            v-for="col in databaseStore.columns"
            :key="col.name"
            class="px-3 py-1.5 max-w-[300px] relative"
            :class="{ 'cell-edited': hasCellEdit(getRowKey(row), col.name) }"
            :title="formatCellValue(getRowKey(row), col.name)"
            @dblclick.stop="handleCellDblClick(getRowKey(row), col.name)"
          >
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
            <!-- Display mode: a foreign key as `id · label` that follows the key on click -->
            <div
              v-else-if="isForeignKey(col.name) && !isCellNull(getRowKey(row), col.name)"
              data-test="fk-cell"
              class="flex items-center gap-1"
            >
              <button
                type="button"
                data-tone="accent"
                class="btn-link truncate"
                :title="`Go to ${databaseStore.foreignKeys.get(col.name)?.referencedTable}`"
                @click="handleFkClick($event, getRowKey(row), col.name)"
                @dblclick.stop
              >
                {{ formatCellValue(getRowKey(row), col.name)
                }}<template v-if="fkLabel(getRowKey(row), col.name)"
                  ><span class="theme-text-muted"> · </span
                  >{{ fkLabel(getRowKey(row), col.name) }}</template
                >
              </button>
            </div>
            <div v-else class="flex items-center gap-1">
              <span class="truncate" :class="cellClass(getRowKey(row), col.name)">
                {{ formatCellValue(getRowKey(row), col.name) }}
              </span>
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
            v-if="databaseStore.tableTab"
            data-test="row-marker"
            class="w-9 text-center font-mono text-[11px] text-[var(--success-color)]"
          >
            +
          </td>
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
.pv-str {
  color: var(--hl-string);
}
.pv-num {
  color: var(--hl-number);
}
.pv-kw {
  color: var(--hl-const);
}

/* Row states as on the board: the marker column says what, the row shows it quietly */
.row-selected {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  box-shadow: inset 2px 0 0 var(--accent-color);
}

.row-edited {
  background: color-mix(in srgb, var(--accent-color) calc(var(--accent-soft-pct) / 2), transparent);
}

.row-deleted {
  color: var(--text-muted);
  text-decoration: line-through;
  box-shadow: inset 2px 0 0 var(--error-color);
}

.row-inserted {
  background: color-mix(in srgb, var(--success-color) 8%, transparent);
  box-shadow: inset 2px 0 0 var(--success-color);
}

/* An edited cell: tinted, with a hairline in the accent */
.cell-edited {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  box-shadow: inset 0 0 0 1px var(--accent-color);
}

/* Jumped-to row highlight (FK navigation) */
.row-jumped-to {
  background: color-mix(in srgb, var(--info-color) 18%, transparent);
  border-left: 2px solid var(--info-color);
  animation: jump-fade 3s ease-out forwards;
}

@keyframes jump-fade {
  0% {
    background: color-mix(in srgb, var(--info-color) 25%, transparent);
  }
  70% {
    background: color-mix(in srgb, var(--info-color) 18%, transparent);
  }
  100% {
    background: transparent;
    border-left-color: transparent;
  }
}
</style>

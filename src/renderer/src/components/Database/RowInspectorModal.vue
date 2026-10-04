<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  ArrowLeft
} from 'lucide-vue-next'
import type { ColumnInfo, ParsedColumnType } from '@shared/types'
import { useDatabaseStore } from '../../stores/databaseStore'
import { parseColumnType } from '../../utils/parseColumnType'
import RowInspectorField from './RowInspectorField.vue'
import BaseModal from '../UI/BaseModal.vue'

const databaseStore = useDatabaseStore()

const SYSTEM_COLUMNS = new Set(['created_at', 'updated_at', 'deleted_at'])

const filter = ref('')
const hideNull = ref(false)
const hideSystem = ref(false)
const focusedColumn = ref<string | null>(null)

const show = computed(() => databaseStore.inspectorOpen)

// Reset local state each time the modal opens
watch(show, (isShown) => {
  if (isShown) {
    filter.value = ''
    hideNull.value = false
    hideSystem.value = false
    focusedColumn.value = null
  }
})

// Clear focus mode whenever we navigate to a different row
watch(
  () => databaseStore.inspectorRowKey,
  () => {
    focusedColumn.value = null
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})

const currentRow = computed<Record<string, unknown> | null>(() => {
  const key = databaseStore.inspectorRowKey
  if (!key) return null
  return databaseStore.rows.find((r) => databaseStore.getRowKey(r) === key) ?? null
})

const allKeys = computed(() => databaseStore.rows.map((r) => databaseStore.getRowKey(r)))
const currentIdx = computed(() => {
  const key = databaseStore.inspectorRowKey
  if (!key) return -1
  return allKeys.value.indexOf(key)
})
const totalOnPage = computed(() => allKeys.value.length)
const canPrev = computed(() => currentIdx.value > 0)
const canNext = computed(() => currentIdx.value >= 0 && currentIdx.value < totalOnPage.value - 1)

const parsedTypes = computed(() => {
  const map = new Map<string, ParsedColumnType>()
  const driver = databaseStore.connectionInfo?.driver
  for (const col of databaseStore.columns) {
    map.set(col.name, parseColumnType(col.type, driver))
  }
  return map
})

function getParsedType(name: string): ParsedColumnType {
  return parsedTypes.value.get(name) ?? { category: 'unknown', raw: '' }
}

function getValue(colName: string): unknown {
  const key = databaseStore.inspectorRowKey
  if (!key) return null
  return databaseStore.getCellDisplayValue(key, colName)
}

function isEdited(colName: string): boolean {
  const key = databaseStore.inspectorRowKey
  if (!key) return false
  return databaseStore.pendingUpdates.get(key)?.edits[colName] !== undefined
}

function isForeignKey(colName: string): boolean {
  return databaseStore.foreignKeys.has(colName)
}

function valueToSearchString(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v)
    } catch {
      return ''
    }
  }
  return String(v)
}

// Sort columns: primary keys first, then original order
const orderedColumns = computed<ColumnInfo[]>(() => {
  const cols = [...databaseStore.columns]
  return cols.sort((a, b) => {
    if (a.isPrimary && !b.isPrimary) return -1
    if (!a.isPrimary && b.isPrimary) return 1
    return 0
  })
})

const visibleColumns = computed<ColumnInfo[]>(() => {
  const q = filter.value.trim().toLowerCase()
  return orderedColumns.value.filter((col) => {
    if (hideSystem.value && SYSTEM_COLUMNS.has(col.name)) return false
    const value = getValue(col.name)
    if (hideNull.value && (value === null || value === undefined)) return false
    if (!q) return true
    if (col.name.toLowerCase().includes(q)) return true
    if (valueToSearchString(value).toLowerCase().includes(q)) return true
    return false
  })
})

const focusedColumnInfo = computed<ColumnInfo | null>(() => {
  if (!focusedColumn.value) return null
  return databaseStore.columns.find((c) => c.name === focusedColumn.value) ?? null
})

const title = computed(() => {
  const table = databaseStore.selectedTable ?? 'row'
  const pkCols = databaseStore.primaryKeyColumns
  if (currentRow.value && pkCols.length > 0) {
    const pkParts = pkCols.map((c) => `${c}=${String(currentRow.value?.[c] ?? '')}`)
    return `Inspect row  ${table}  ${pkParts.join(', ')}`
  }
  return `Inspect row  ${table}`
})

function close() {
  databaseStore.closeInspector()
}

function stepPrev() {
  if (!canPrev.value) return
  databaseStore.stepInspector(-1)
}

function stepNext() {
  if (!canNext.value) return
  databaseStore.stepInspector(1)
}

// Keys are handled on the dialog body, so they run before the overlay
// registry's window listener: Escape in focus mode only leaves focus mode
// (preventDefault tells the registry to leave the dialog open)
function handleKeydown(e: KeyboardEvent) {
  if (!show.value) return
  if (e.key === 'Escape') {
    if (focusedColumn.value) {
      e.preventDefault()
      focusedColumn.value = null
    }
    return
  }
  // Don't hijack arrows while typing in the filter input
  const target = e.target as HTMLElement | null
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return

  if (e.key === 'ArrowLeft') {
    e.preventDefault()
    stepPrev()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    stepNext()
  }
}

function handleExpand(colName: string) {
  focusedColumn.value = colName
}

function handleFkJump(colName: string) {
  const value = getValue(colName)
  close()
  databaseStore.navigateToForeignKey(colName, value)
}
</script>

<template>
  <BaseModal :open="show" title="Inspect row" size="lg" @close="close">
    <template #header>
      <div class="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div class="flex items-center gap-2 min-w-0">
          <button
            v-if="focusedColumn"
            class="h-5 px-1.5 flex items-center gap-1 rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors text-[11px]"
            @click="focusedColumn = null"
          >
            <ArrowLeft class="w-3 h-3" />
            Back
          </button>
          <span class="text-[11px] theme-text-muted truncate" :title="title">
            {{ focusedColumn ? `${focusedColumn}  (${databaseStore.selectedTable})` : title }}
          </span>
        </div>

        <div class="flex items-center gap-1 flex-shrink-0">
              <!-- Row navigation -->
              <button
                class="w-7 h-7 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:pointer-events-none"
                :disabled="!canPrev"
                title="Previous row (←)"
                @click="stepPrev"
              >
                <ChevronLeft class="w-4 h-4" />
              </button>
              <span v-if="totalOnPage > 0" class="text-[10px] theme-text-muted font-mono px-1 tabular-nums min-w-[56px] text-center">
                Row {{ currentIdx + 1 }} of {{ totalOnPage }}
              </span>
              <button
                class="w-7 h-7 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:pointer-events-none"
                :disabled="!canNext"
                title="Next row (→)"
                @click="stepNext"
              >
                <ChevronRight class="w-4 h-4" />
              </button>

        </div>
      </div>
    </template>

    <div class="flex h-full flex-col" @keydown="handleKeydown">
          <!-- Toolbar (hidden in focus mode) -->
          <div
            v-if="!focusedColumn"
            class="flex items-center gap-3 px-4 py-2 border-b theme-border flex-shrink-0"
          >
            <div class="relative flex-1 min-w-0">
              <Search class="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 theme-text-muted" />
              <input
                v-model="filter"
                type="text"
                placeholder="Filter fields by name or value…"
                class="w-full pl-7 pr-2 py-1 text-xs rounded theme-bg-primary border theme-border theme-text-primary placeholder:theme-text-muted focus:outline-none focus:border-purple-500/60"
              />
            </div>
            <label class="flex items-center gap-1.5 text-[11px] theme-text-secondary cursor-pointer select-none">
              <input v-model="hideNull" type="checkbox" class="w-3 h-3" />
              Hide null
            </label>
            <label class="flex items-center gap-1.5 text-[11px] theme-text-secondary cursor-pointer select-none">
              <input v-model="hideSystem" type="checkbox" class="w-3 h-3" />
              Hide system
            </label>
          </div>

          <!-- Body -->
          <div class="flex-1 min-h-0 overflow-auto">
            <!-- Focus mode: single field -->
            <div
              v-if="focusedColumn && focusedColumnInfo"
              class="h-full flex flex-col p-4"
            >
              <RowInspectorField
                :column="focusedColumnInfo"
                :parsed-type="getParsedType(focusedColumnInfo.name)"
                :value="getValue(focusedColumnInfo.name)"
                :edited="isEdited(focusedColumnInfo.name)"
                :is-foreign-key="isForeignKey(focusedColumnInfo.name)"
                :query="filter"
                focused
                @fk-jump="handleFkJump(focusedColumnInfo!.name)"
              />
            </div>

            <!-- List mode -->
            <div v-else-if="currentRow">
              <div v-if="visibleColumns.length === 0" class="p-6 text-center text-xs theme-text-muted">
                No matching fields
              </div>
              <RowInspectorField
                v-for="col in visibleColumns"
                :key="col.name"
                :column="col"
                :parsed-type="getParsedType(col.name)"
                :value="getValue(col.name)"
                :edited="isEdited(col.name)"
                :is-foreign-key="isForeignKey(col.name)"
                :query="filter"
                @expand="handleExpand(col.name)"
                @fk-jump="handleFkJump(col.name)"
              />
            </div>

            <div v-else class="p-6 text-center text-xs theme-text-muted">
              Row no longer available
            </div>
          </div>
    </div>
  </BaseModal>
</template>

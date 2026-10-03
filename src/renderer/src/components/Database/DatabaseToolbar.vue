<script setup lang="ts">
import { ref, computed, watch, shallowRef } from 'vue'
import {
  Filter,
  Terminal,
  Play,
  X,
  Plus,
  Sparkles,
  Loader2,
  Bot,
  Trash2,
  Undo2,
  Save,
  Copy
} from 'lucide-vue-next'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { format } from 'sql-formatter'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAI } from '../../composables/useAI'
import AISqlModal from './AISqlModal.vue'
import { addEditorCommands } from '../../utils/editorKeybindings'
import type { FilterOperator } from '@shared/types'
import type * as Monaco from 'monaco-editor'

const databaseStore = useDatabaseStore()
const settingsStore = useSettingsStore()
const { isConfigured: isAIEnabled } = useAI()

// AI Modal state
const showAIModal = ref(false)

function handleApplyAIQuery(sql: string) {
  localSql.value = sql
  databaseStore.setRawSql(sql)
}

// Monaco references
const monacoRef = shallowRef<typeof Monaco | null>(null)
const editorRef = shallowRef<Monaco.editor.IStandaloneCodeEditor | null>(null)

// Local SQL value for two-way binding
const localSql = ref(databaseStore.rawSql)

// Sync local value with store
watch(
  () => databaseStore.rawSql,
  (newVal) => {
    if (newVal !== localSql.value) {
      localSql.value = newVal
    }
  }
)

// Update store when local value changes
watch(localSql, (newVal) => {
  if (newVal !== databaseStore.rawSql) {
    databaseStore.setRawSql(newVal)
  }
})

// Default to first column
const defaultColumn = computed(() => databaseStore.columns[0]?.name || '')

// Filter form state
const newFilterColumn = ref('')
const newFilterOperator = ref<FilterOperator>('=')
const newFilterValue = ref('')

// Editor height - reactive ref
const editorHeight = ref(80)

// Update editor height based on content
watch(
  localSql,
  (sql) => {
    const lineCount = (sql.match(/\n/g) || []).length + 1
    const lineHeight = 20
    const padding = 32
    const newHeight = Math.max(80, Math.min(250, lineCount * lineHeight + padding))
    editorHeight.value = newHeight

    // Force Monaco to update layout
    if (editorRef.value) {
      setTimeout(() => editorRef.value?.layout(), 0)
    }
  },
  { immediate: true }
)

// Editor theme based on app theme
const editorTheme = computed(() => (settingsStore.settings.theme === 'light' ? 'vs' : 'vs-dark'))

// Monaco editor options
const editorOptions: Monaco.editor.IStandaloneEditorConstructionOptions = {
  minimap: { enabled: false },
  lineNumbers: 'off',
  glyphMargin: false,
  folding: false,
  lineDecorationsWidth: 0,
  lineNumbersMinChars: 0,
  scrollBeyondLastLine: false,
  renderLineHighlight: 'none',
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  overviewRulerBorder: false,
  scrollbar: {
    vertical: 'hidden',
    horizontal: 'hidden',
    verticalScrollbarSize: 0,
    horizontalScrollbarSize: 0
  },
  fontSize: 12,
  fontFamily: 'Menlo, Monaco, "Courier New", monospace',
  padding: { top: 8, bottom: 8 },
  wordWrap: 'on',
  automaticLayout: true
}

// Set default column when columns load or filters panel opens
watch(
  [() => databaseStore.columns, () => databaseStore.showFilters],
  () => {
    if (!newFilterColumn.value && defaultColumn.value) {
      newFilterColumn.value = defaultColumn.value
    }
  },
  { immediate: true }
)

function handleBeforeMount(monaco: typeof Monaco) {
  monacoRef.value = monaco
}

function handleEditorMount(editor: Monaco.editor.IStandaloneCodeEditor) {
  editorRef.value = editor

  // Add Cmd+Enter / Ctrl+Enter keybinding
  if (monacoRef.value) {
    const monaco = monacoRef.value
    addEditorCommands(editor, [
      [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => handleExecuteRawSql()]
    ])
  }
}

// Local loading state with minimum duration
const isRunning = ref(false)
const isAddingFilter = ref(false)
const MIN_LOADING_DURATION = 400 // ms

async function handleExecuteRawSql() {
  if (isRunning.value) return

  isRunning.value = true
  const startTime = Date.now()

  try {
    await databaseStore.executeRawSql()
  } finally {
    // Ensure minimum loading duration for better UX feedback
    const elapsed = Date.now() - startTime
    const remaining = MIN_LOADING_DURATION - elapsed

    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining))
    }

    isRunning.value = false
  }
}

function handleBeautifySql() {
  try {
    const formatted = format(databaseStore.rawSql, {
      language: 'mysql',
      tabWidth: 2,
      keywordCase: 'upper'
    })
    databaseStore.setRawSql(formatted)
  } catch {
    // If formatting fails, leave as-is
  }
}

async function handleRemoveFilter(index: number) {
  databaseStore.removeFilter(index)
  await databaseStore.applyFilters()
}

async function handleAddFilter() {
  if (!newFilterColumn.value || isAddingFilter.value) return

  // For null operators, value is not needed
  const needsValue = !['is null', 'is not null'].includes(newFilterOperator.value)
  if (needsValue && !newFilterValue.value) return

  isAddingFilter.value = true
  const startTime = Date.now()

  databaseStore.addFilter({
    column: newFilterColumn.value,
    operator: newFilterOperator.value,
    value: needsValue ? newFilterValue.value : undefined
  })

  // Reset form to defaults
  newFilterColumn.value = defaultColumn.value
  newFilterOperator.value = '='
  newFilterValue.value = ''

  try {
    // Auto-apply filters
    await databaseStore.applyFilters()
  } finally {
    // Ensure minimum loading duration for better UX feedback
    const elapsed = Date.now() - startTime
    const remaining = MIN_LOADING_DURATION - elapsed

    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining))
    }

    isAddingFilter.value = false
  }
}
</script>

<template>
  <div class="flex items-center gap-2 px-3 py-2 border-b theme-border flex-shrink-0">
    <!-- Table info -->
    <div v-if="!databaseStore.rawSqlMode" class="flex items-center gap-2">
      <span v-if="databaseStore.selectedTable" class="text-xs font-medium theme-text-primary">
        {{ databaseStore.selectedTable }}
      </span>
      <span v-if="databaseStore.totalRows > 0" class="text-[10px] theme-text-muted">
        {{ databaseStore.totalRows.toLocaleString() }} rows
      </span>
    </div>

    <!-- Raw SQL mode indicator -->
    <div v-else class="flex items-center gap-2">
      <Terminal class="w-3.5 h-3.5 theme-text-muted" />
      <span class="text-xs font-medium theme-text-primary">Raw SQL</span>
    </div>

    <div class="flex-1" />

    <!-- Execution time -->
    <span v-if="databaseStore.lastExecutionTime > 0" class="text-[10px] theme-text-muted">
      {{ databaseStore.lastExecutionTime }}ms
    </span>

    <!-- Editing actions -->
    <template
      v-if="databaseStore.isEditable && databaseStore.selectedTable && !databaseStore.rawSqlMode"
    >
      <div class="h-4 border-l theme-border" />

      <!-- Insert row -->
      <button
        class="flex items-center gap-1 px-2 py-1 rounded text-xs theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
        title="Insert new row"
        @click="databaseStore.insertNewRow()"
      >
        <Plus class="w-3.5 h-3.5" />
      </button>

      <!-- Duplicate row -->
      <button
        class="flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors"
        :class="
          databaseStore.selectedRowKeys.length === 1
            ? 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
            : 'theme-text-secondary opacity-40 cursor-not-allowed'
        "
        :disabled="databaseStore.selectedRowKeys.length !== 1"
        title="Duplicate selected row (Cmd+D)"
        @click="databaseStore.duplicateRow(databaseStore.selectedRowKeys[0])"
      >
        <Copy class="w-3.5 h-3.5" />
      </button>

      <!-- Delete selected -->
      <button
        class="flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors"
        :class="
          databaseStore.selectedRowKeys.length > 0
            ? 'text-red-400 hover:bg-red-900/20'
            : 'theme-text-secondary opacity-40 cursor-not-allowed'
        "
        :disabled="databaseStore.selectedRowKeys.length === 0"
        title="Mark for deletion (Delete)"
        @click="databaseStore.markForDeletion()"
      >
        <Trash2 class="w-3.5 h-3.5" />
      </button>

      <!-- Discard changes -->
      <button
        v-if="databaseStore.hasPendingChanges"
        class="flex items-center gap-1 px-2 py-1 rounded text-xs text-orange-400 hover:bg-orange-900/20 transition-colors"
        title="Discard all changes (Cmd+Z)"
        @click="databaseStore.discardAllChanges()"
      >
        <Undo2 class="w-3.5 h-3.5" />
        <span class="hidden sm:inline">Discard</span>
      </button>

      <!-- Commit changes -->
      <button
        v-if="databaseStore.hasPendingChanges"
        class="flex items-center gap-1 px-2 py-1 rounded text-xs bg-green-600 hover:bg-green-500 text-white transition-colors"
        :disabled="databaseStore.isCommitting"
        title="Commit changes (Cmd+S)"
        @click="databaseStore.commitChanges()"
      >
        <Loader2 v-if="databaseStore.isCommitting" class="w-3.5 h-3.5 animate-spin" />
        <Save v-else class="w-3.5 h-3.5" />
        <span class="hidden sm:inline">Commit</span>
        <span class="bg-white/20 px-1 rounded text-[10px]">
          {{ databaseStore.pendingChangeCount }}
        </span>
      </button>
    </template>

    <!-- Read-only indicator -->
    <span
      v-if="
        !databaseStore.isEditable && databaseStore.selectedTable && !databaseStore.rawSqlMode
      "
      class="text-[10px] theme-text-muted italic"
    >
      Read-only (no primary key)
    </span>

    <!-- Filter toggle (only in table mode) -->
    <button
      v-if="!databaseStore.rawSqlMode && databaseStore.selectedTable"
      class="flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors"
      :class="[
        databaseStore.showFilters
          ? 'theme-accent-bg'
          : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
      ]"
      :style="databaseStore.showFilters ? { color: 'var(--accent-text)' } : {}"
      title="Toggle filters"
      @click="databaseStore.toggleFilters()"
    >
      <Filter class="w-3.5 h-3.5" />
      <span v-if="databaseStore.filters.length > 0">({{ databaseStore.filters.length }})</span>
    </button>

    <!-- Raw SQL toggle -->
    <button
      class="flex items-center gap-1 px-2 py-1 rounded text-xs transition-colors"
      :class="[
        databaseStore.rawSqlMode
          ? 'theme-accent-bg'
          : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
      ]"
      :style="databaseStore.rawSqlMode ? { color: 'var(--accent-text)' } : {}"
      title="Toggle raw SQL mode"
      @click="databaseStore.toggleRawSqlMode()"
    >
      <Terminal class="w-3.5 h-3.5" />
    </button>
  </div>

  <!-- Filters panel (when visible) -->
  <div
    v-if="databaseStore.showFilters && !databaseStore.rawSqlMode"
    class="px-3 py-2 border-b theme-border theme-bg-primary flex-shrink-0"
  >
    <!-- Existing filters -->
    <div v-if="databaseStore.filters.length > 0" class="flex flex-wrap gap-2 mb-2">
      <div
        v-for="(filter, index) in databaseStore.filters"
        :key="index"
        class="flex items-center gap-1 px-2 py-1 rounded bg-blue-500/20 text-xs"
      >
        <span class="font-medium">{{ filter.column }}</span>
        <span class="opacity-70">{{ filter.operator }}</span>
        <span v-if="filter.value">{{ filter.value }}</span>
        <button class="ml-1 opacity-60 hover:opacity-100" @click="handleRemoveFilter(index)">
          <X class="w-3 h-3" />
        </button>
      </div>
    </div>

    <!-- Add filter form -->
    <div class="flex items-center gap-2">
      <select
        v-model="newFilterColumn"
        class="px-2 py-1 text-xs theme-bg-secondary theme-text-primary rounded border theme-border"
      >
        <option v-for="col in databaseStore.columns" :key="col.name" :value="col.name">
          {{ col.name }}
        </option>
      </select>
      <select
        v-model="newFilterOperator"
        class="px-2 py-1 text-xs theme-bg-secondary theme-text-primary rounded border theme-border"
      >
        <option value="=">=</option>
        <option value="!=">!=</option>
        <option value="like">LIKE</option>
        <option value=">">&gt;</option>
        <option value="<">&lt;</option>
        <option value=">=">≥</option>
        <option value="<=">≤</option>
        <option value="is null">IS NULL</option>
        <option value="is not null">IS NOT NULL</option>
      </select>
      <input
        v-if="!['is null', 'is not null'].includes(newFilterOperator)"
        v-model="newFilterValue"
        type="text"
        placeholder="Value..."
        class="flex-1 px-2 py-1 text-xs theme-bg-secondary theme-text-primary rounded border theme-border"
        @keydown.enter="handleAddFilter"
      />
      <button
        class="px-2 py-1 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed"
        :disabled="!newFilterColumn || isAddingFilter"
        @click="handleAddFilter"
      >
        <Loader2 v-if="isAddingFilter" class="w-3 h-3 animate-spin" />
        <Plus v-else class="w-3 h-3" />
        Add
      </button>
      <button
        v-if="databaseStore.filters.length > 0"
        class="px-2 py-1 text-xs rounded theme-text-secondary hover:theme-bg-hover"
        @click="databaseStore.clearFilters()"
      >
        Clear All
      </button>
    </div>
  </div>

  <!-- Raw SQL editor (when visible) -->
  <div
    v-if="databaseStore.rawSqlMode"
    class="px-3 py-3 border-b theme-border theme-bg-primary flex-shrink-0"
  >
    <div class="flex gap-3">
      <div
        class="flex-1 rounded-lg border theme-border overflow-hidden theme-bg-secondary transition-all duration-150 sql-editor-container"
        :style="{ height: editorHeight + 'px' }"
      >
        <VueMonacoEditor
          v-model:value="localSql"
          language="sql"
          :theme="editorTheme"
          :options="editorOptions"
          @beforeMount="handleBeforeMount"
          @mount="handleEditorMount"
        />
      </div>
      <div class="flex flex-col gap-1">
        <button
          class="px-3 py-1.5 text-xs rounded bg-green-600 hover:bg-green-500 text-white transition-colors flex items-center gap-1"
          :disabled="isRunning || !databaseStore.rawSql.trim()"
          title="Run query (Cmd+Enter)"
          @click="handleExecuteRawSql"
        >
          <Loader2 v-if="isRunning" class="w-3 h-3 animate-spin" />
          <Play v-else class="w-3 h-3" />
          Run
        </button>
        <button
          class="px-3 py-1.5 text-xs rounded theme-bg-secondary hover:theme-bg-hover theme-text-secondary hover:theme-text-primary transition-colors flex items-center gap-1 border theme-border"
          :disabled="!databaseStore.rawSql.trim()"
          title="Format SQL"
          @click="handleBeautifySql"
        >
          <Sparkles class="w-3 h-3" />
          Format
        </button>
        <button
          v-if="isAIEnabled"
          class="px-3 py-1.5 text-xs rounded bg-purple-600 hover:bg-purple-500 text-white transition-colors flex items-center gap-1"
          title="AI SQL Assistant"
          @click="showAIModal = true"
        >
          <Bot class="w-3 h-3" />
          AI
        </button>
      </div>
    </div>
    <div class="mt-1 text-[10px] theme-text-muted">Cmd+Enter to run • SQL syntax highlighting</div>
  </div>

  <!-- AI SQL Modal -->
  <AISqlModal :show="showAIModal" @close="showAIModal = false" @apply="handleApplyAIQuery" />
</template>

<style scoped>
.sql-editor-container {
  padding: 4px 12px;
}

.sql-editor-container :deep(.monaco-editor),
.sql-editor-container :deep(.monaco-editor-background),
.sql-editor-container :deep(.monaco-editor .margin) {
  background: transparent !important;
}
</style>

<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { Play, Loader2, Download } from 'lucide-vue-next'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { format } from 'sql-formatter'
import type * as Monaco from 'monaco-editor'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { addEditorCommands } from '../../utils/editorKeybindings'
import { statementKind } from '../../stores/database/sqlTab'
import DatabaseGrid from './DatabaseGrid.vue'
import AskLine from './AskLine.vue'
import ProposalCard from './ProposalCard.vue'

// A SQL tab: the query in Monaco, Format · Run, the ask line and its proposal, the result in the grid
const databaseStore = useDatabaseStore()
const settingsStore = useSettingsStore()

// The proposal under the editor: the newest answer, or the earlier one picked
const shownProposal = computed(() => {
  const tab = databaseStore.sqlTab
  return tab && tab.shown !== null ? (tab.proposals[tab.shown] ?? null) : null
})
// Apply puts the proposal in the editor as one edit (⌘Z brings the query back)
function applyProposal(sql: string): void {
  const editor = editorRef.value
  const model = editor?.getModel()
  if (editor && model) {
    editor.pushUndoStop()
    editor.executeEdits('proposal', [{ range: model.getFullModelRange(), text: sql }])
    editor.pushUndoStop()
  }
  databaseStore.setRawSql(sql)
  if (databaseStore.sqlTab) databaseStore.sqlTab.shown = null
}
async function applyAndRun(sql: string): Promise<void> {
  applyProposal(sql)
  await databaseStore.executeRawSql()
}
function dismissProposal(): void {
  if (databaseStore.sqlTab) databaseStore.sqlTab.shown = null
}

const kind = computed(() => statementKind(databaseStore.rawSql))
const rowsLabel = computed(() => {
  const n = databaseStore.totalRows
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'row' : 'rows'}`
})

const editorRef = shallowRef<Monaco.editor.IStandaloneCodeEditor | null>(null)
const monacoRef = shallowRef<typeof Monaco | null>(null)
const editorTheme = computed(() => (settingsStore.settings.theme === 'light' ? 'vs' : 'vs-dark'))
const editorOptions: Monaco.editor.IStandaloneEditorConstructionOptions = {
  minimap: { enabled: false },
  lineNumbers: 'on',
  lineNumbersMinChars: 3,
  glyphMargin: false,
  folding: false,
  scrollBeyondLastLine: false,
  renderLineHighlight: 'none',
  overviewRulerLanes: 0,
  scrollbar: { vertical: 'auto', horizontal: 'hidden', verticalScrollbarSize: 6 },
  fontSize: 12,
  fontFamily: 'Geist Mono, Menlo, monospace',
  padding: { top: 8, bottom: 8 },
  wordWrap: 'on',
  automaticLayout: true
}
// The editor grows with the query, between four and twelve lines
const editorHeight = computed(() => {
  const lines = (databaseStore.rawSql.match(/\n/g) || []).length + 1
  return Math.max(84, Math.min(240, lines * 20 + 24))
})
watch(editorHeight, () => setTimeout(() => editorRef.value?.layout(), 0))

function handleBeforeMount(monaco: typeof Monaco) {
  monacoRef.value = monaco
}
function handleEditorMount(editor: Monaco.editor.IStandaloneCodeEditor) {
  editorRef.value = editor
  const monaco = monacoRef.value
  if (!monaco) return
  addEditorCommands(editor, [
    [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () => void databaseStore.executeRawSql()],
    [monaco.KeyMod.Shift | monaco.KeyMod.Alt | monaco.KeyCode.KeyF, formatSql]
  ])
}
function formatSql() {
  const driver = databaseStore.connectionInfo?.driver
  try {
    databaseStore.setRawSql(
      format(databaseStore.rawSql, {
        language: driver === 'pgsql' ? 'postgresql' : driver === 'sqlite' ? 'sqlite' : 'mysql',
        tabWidth: 2,
        keywordCase: 'upper'
      })
    )
  } catch {
    // leave it as typed
  }
}
function focus() {
  editorRef.value?.focus()
}
defineExpose({ focus })
</script>

<template>
  <div class="flex min-h-0 flex-1 flex-col">
    <div
      data-test="sql-toolbar"
      class="flex h-[34px] flex-none items-center gap-2 border-b theme-border px-3 text-xs theme-bg-primary"
    >
      <span class="font-medium theme-text-primary">{{
        databaseStore.sqlTab?.explain ? 'Explain' : 'SQL'
      }}</span>
      <span
        v-if="databaseStore.sqlTab?.explain || databaseStore.sqlTab?.result"
        class="font-mono text-[11px] theme-text-muted"
        >{{ rowsLabel }} · {{ databaseStore.lastExecutionTime }} ms</span
      >
      <button
        v-if="databaseStore.sqlTab?.explain"
        data-test="back-to-result"
        type="button"
        class="theme-accent hover:underline"
        @click="databaseStore.clearExplain()"
      >
        Back to result
      </button>
      <span
        v-if="kind !== 'empty'"
        data-test="statement-kind"
        class="rounded px-1.5 text-[10px] uppercase tracking-[.06em]"
        :class="kind === 'read' ? 'kind-read' : 'kind-write'"
        >{{ kind === 'read' ? 'read-only' : 'write' }}</span
      >
      <span class="ml-auto" />
      <button
        data-test="explain"
        type="button"
        class="flex h-6 items-center rounded px-2 theme-text-secondary hover:theme-bg-hover hover:theme-text-primary disabled:opacity-40"
        :disabled="kind !== 'read' || databaseStore.isExecutingQuery"
        title="The driver's plan for this query"
        @click="databaseStore.explainActive()"
      >
        Explain
      </button>
      <button
        data-test="format"
        type="button"
        class="flex h-6 items-center rounded px-2 theme-text-secondary hover:theme-bg-hover hover:theme-text-primary disabled:opacity-40"
        :disabled="kind === 'empty'"
        @click="formatSql"
      >
        Format
      </button>
      <button
        data-test="run"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2.5 font-semibold theme-accent-bg disabled:opacity-60"
        :style="{ color: 'var(--accent-text)' }"
        :disabled="kind === 'empty' || databaseStore.isExecutingQuery"
        @click="databaseStore.executeRawSql()"
      >
        <Loader2 v-if="databaseStore.isExecutingQuery" class="h-3 w-3 animate-spin" />
        <Play v-else class="h-3 w-3" />
        Run <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
    </div>
    <div
      class="sql-editor flex-none border-b theme-border theme-bg-primary"
      :style="{ height: editorHeight + 'px' }"
    >
      <VueMonacoEditor
        :value="databaseStore.rawSql"
        language="sql"
        :theme="editorTheme"
        :options="editorOptions"
        @update:value="(v: string) => databaseStore.setRawSql(v ?? '')"
        @beforeMount="handleBeforeMount"
        @mount="handleEditorMount"
      />
    </div>
    <AskLine v-if="databaseStore.sqlTab" :tab="databaseStore.sqlTab" />
    <ProposalCard
      v-if="shownProposal"
      :key="databaseStore.sqlTab!.shown ?? -1"
      :proposal="shownProposal"
      :current="databaseStore.rawSql"
      @apply="applyProposal"
      @apply-run="applyAndRun"
      @dismiss="dismissProposal"
    />
    <DatabaseGrid class="min-h-0 flex-1" />
    <div
      class="flex h-7 flex-none items-center gap-3 border-t theme-border px-3 text-[11px] theme-bg-secondary theme-text-muted"
    >
      <span v-if="databaseStore.sqlTab?.explain || databaseStore.sqlTab?.result">{{
        rowsLabel
      }}</span>
      <span v-else>Run the query to see its rows</span>
      <button
        v-if="databaseStore.sqlTab?.result"
        data-test="export-csv"
        type="button"
        class="ml-auto flex h-5 items-center gap-1 rounded px-1.5 hover:theme-bg-hover hover:theme-text-primary disabled:opacity-50"
        :disabled="databaseStore.exporting"
        title="The query's rows, up to 10,000, to a CSV file"
        @click="databaseStore.exportCsv()"
      >
        <Download class="h-3 w-3" />
        {{ databaseStore.exporting ? 'Exporting…' : 'Export CSV' }}
      </button>
    </div>
  </div>
</template>

<style scoped>
/* The fill says read or write; ok and warn text on their own fill fails AA in light */
.kind-read {
  background: color-mix(in srgb, var(--success-color) 12%, transparent);
  color: var(--text-primary);
}
.kind-write {
  background: color-mix(in srgb, var(--warning-color) 12%, transparent);
  color: var(--text-primary);
}
.sql-editor :deep(.monaco-editor),
.sql-editor :deep(.monaco-editor-background),
.sql-editor :deep(.monaco-editor .margin) {
  background: transparent !important;
}
</style>

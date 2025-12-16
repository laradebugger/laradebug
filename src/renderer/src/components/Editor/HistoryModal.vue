<script setup lang="ts">
import { computed } from 'vue'
import { X, Clock, Trash2 } from 'lucide-vue-next'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import { useHistoryStore } from '../../stores/historyStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'

const historyStore = useHistoryStore()
const sessionStore = useSessionStore()
const projectStore = useProjectStore()
const settingsStore = useSettingsStore()

const editorTheme = computed(() => (settingsStore.theme === 'light' ? 'vs' : 'vs-dark'))

const entries = computed(() => historyStore.entries)

const editorOptions = {
  readOnly: true,
  fontSize: 12,
  fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', Menlo, Monaco, monospace",
  lineNumbers: 'off' as const,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 4,
  wordWrap: 'on' as const,
  padding: { top: 8, bottom: 8 },
  renderLineHighlight: 'none' as const,
  scrollbar: {
    vertical: 'hidden' as const,
    horizontal: 'hidden' as const
  },
  overviewRulerLanes: 0,
  hideCursorInOverviewRuler: true,
  overviewRulerBorder: false,
  folding: false,
  glyphMargin: false,
  lineDecorationsWidth: 0,
  lineNumbersMinChars: 0,
  domReadOnly: true,
  cursorStyle: 'line' as const,
  renderValidationDecorations: 'off' as const
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  const now = new Date()
  const diff = now.getTime() - date.getTime()

  if (diff < 60000) {
    return 'Just now'
  }

  if (diff < 3600000) {
    const minutes = Math.floor(diff / 60000)
    return `${minutes}m ago`
  }

  if (diff < 86400000) {
    const hours = Math.floor(diff / 3600000)
    return `${hours}h ago`
  }

  return (
    date.toLocaleDateString() +
    ' ' +
    date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  )
}

function formatExecutionTime(ms?: number): string {
  if (!ms) return ''
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(2)}s`
}

function getCodeHeight(code: string): number {
  const lines = code.split('\n').length
  const lineHeight = 18
  const padding = 16
  const maxHeight = 150
  return Math.min(lines * lineHeight + padding, maxHeight)
}

function loadEntry(entry: { code: string }) {
  if (projectStore.activeProject) {
    sessionStore.updateCode(projectStore.activeProject.id, entry.code)
  }
  historyStore.closeModal()
}

function handleClearHistory() {
  if (projectStore.activeProject) {
    historyStore.clearHistory(projectStore.activeProject.id)
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="historyStore.isModalOpen"
        class="fixed inset-0 z-50 flex items-center justify-center"
      >
        <!-- Backdrop -->
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-sm"
          @click="historyStore.closeModal"
        ></div>

        <!-- Modal -->
        <div
          class="relative w-full max-w-2xl max-h-[80vh] m-4 theme-bg-secondary rounded-lg shadow-xl border theme-border flex flex-col"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <div class="flex items-center gap-2">
              <Clock class="w-4 h-4 theme-text-secondary" />
              <h2 class="text-sm font-semibold theme-text-primary">Run History</h2>
              <span
                class="px-1.5 py-0.5 text-[10px] font-medium rounded theme-bg-tertiary theme-text-secondary"
              >
                {{ entries.length }} / 5
              </span>
            </div>
            <div class="flex items-center gap-2">
              <button
                v-if="entries.length > 0"
                class="flex items-center gap-1 px-2 py-1 text-xs theme-text-secondary hover:text-red-400 hover:theme-bg-hover rounded transition-colors"
                @click="handleClearHistory"
                title="Clear history"
              >
                <Trash2 class="w-3 h-3" />
                Clear
              </button>
              <button
                class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
                @click="historyStore.closeModal"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Content -->
          <div class="flex-1 overflow-auto p-4">
            <div
              v-if="entries.length === 0"
              class="flex flex-col items-center justify-center py-12 theme-text-muted"
            >
              <Clock class="w-8 h-8 mb-2 opacity-50" />
              <p class="text-sm">No run history yet</p>
              <p class="text-xs mt-1">Run some code to see it here</p>
            </div>

            <div v-else class="space-y-3">
              <div
                v-for="entry in entries"
                :key="entry.id"
                class="group theme-bg-tertiary/50 rounded-lg border theme-border hover:border-amber-500/50 hover:theme-bg-tertiary transition-all cursor-pointer overflow-hidden"
                @click="loadEntry(entry)"
              >
                <!-- Entry Header -->
                <div class="flex items-center justify-between px-3 py-2 theme-bg-tertiary/80">
                  <div class="flex items-center gap-2 text-xs theme-text-secondary">
                    <Clock class="w-3 h-3" />
                    <span>{{ formatTimestamp(entry.timestamp) }}</span>
                    <span v-if="entry.executionTime" class="theme-text-muted">
                      ({{ formatExecutionTime(entry.executionTime) }})
                    </span>
                  </div>
                  <span
                    class="px-2 py-0.5 text-[10px] font-semibold bg-amber-500 text-black rounded opacity-0 group-hover:opacity-100 transition-opacity"
                  >
                    Click to load
                  </span>
                </div>

                <!-- Code Preview with Syntax Highlighting -->
                <div
                  class="code-preview px-3"
                  :style="{ height: getCodeHeight(entry.code) + 'px' }"
                >
                  <VueMonacoEditor
                    :value="entry.code"
                    language="php"
                    :theme="editorTheme"
                    :options="editorOptions"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: all 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95);
}

.code-preview {
  pointer-events: none;
}

.code-preview :deep(.monaco-editor) {
  background: transparent !important;
}

.code-preview :deep(.monaco-editor .margin) {
  background: transparent !important;
}

.code-preview :deep(.monaco-editor .monaco-editor-background) {
  background: transparent !important;
}
</style>

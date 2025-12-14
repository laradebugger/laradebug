<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useTabStore } from '../../stores/tabStore'
import { useTinker } from '../../composables/useTinker'
import CodeEditor from './CodeEditor.vue'
import OutputContainer from './OutputContainer.vue'
import SQLPanel from './SQLPanel.vue'
import DebuggerPanel from './DebuggerPanel.vue'
import PailPanel from './PailPanel.vue'
import HistoryModal from './HistoryModal.vue'
import DebuggerInstallModal from './DebuggerInstallModal.vue'
import { Play, Trash2, Zap, LayoutGrid, History, Loader2 } from 'lucide-vue-next'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useDebugger } from '../../composables/useDebugger'
import { usePailStore } from '../../stores/pailStore'
import { usePail } from '../../composables/usePail'
import { useHttpStore } from '../../stores/httpStore'
import { usePanelModeStore } from '../../stores/panelModeStore'
import { useHistoryStore } from '../../stores/historyStore'

const projectStore = useProjectStore()
const tabStore = useTabStore()
const debuggerStore = useDebuggerStore()
const pailStore = usePailStore()
const httpStore = useHttpStore()
const panelModeStore = usePanelModeStore()
const historyStore = useHistoryStore()
const { toggleServer } = useDebugger()
const { toggle: togglePail } = usePail(() => projectPath.value)

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, clearOutput } = useTinker(() => projectPath.value)

// Environment badge
const projectEnv = ref<string>('unknown')

async function loadProjectEnv() {
  if (projectPath.value) {
    const result = await window.electronAPI.getProjectEnv(projectPath.value)
    projectEnv.value = result.env
  }
}

async function checkDebuggerInstallation() {
  if (projectPath.value) {
    const hasDebugger = await window.electronAPI.checkDebuggerInstalled(projectPath.value)
    debuggerStore.setInstalled(hasDebugger)
    // Auto-enable Debugger listening if package is installed
    debuggerStore.setListening(hasDebugger)
  }
}

// Reload environment and check debugger packages when project changes
watch(projectPath, () => {
  loadProjectEnv()
  checkDebuggerInstallation()
}, { immediate: true })

const isProduction = computed(() => projectEnv.value === 'production')
const envLabel = computed(() => projectEnv.value.toUpperCase())

// Resizable split pane - all values in percentages
// Default: Code 40%, Output 30%, SQL 15%, Debugger 15%
const codeWidth = ref(40) // percentage
const sqlPanelWidth = ref(15) // percentage
const debuggerPanelWidth = ref(15) // percentage
const pailPanelWidth = ref(15) // percentage
const isResizing = ref(false)
const isResizingSql = ref(false)
const isResizingDebugger = ref(false)
const isResizingPail = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

const MIN_PANEL_WIDTH = 10 // minimum percentage

// Computed panel visibility (respects Static/Dynamic mode)
// Dynamic: only show panels when they have data
// Static: always show all panels
const showSql = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, show if there are SQL queries OR if panel was previously shown (stays open until manually closed)
  return (activeTab.value?.sqlQueries?.length ?? 0) > 0 || hasShownSql.value
})

const showDebugger = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, show if there are debugger events OR if panel was previously shown
  return debuggerStore.eventCount > 0 || hasShownDebugger.value
})

const showPail = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, show if there are Pail logs OR if panel was previously shown
  return pailStore.logCount > 0 || hasShownPail.value
})

// Track first-time visibility for accordion animation
const hasShownSql = ref(false)
const hasShownDebugger = ref(false)
const hasShownPail = ref(false)

// Computed delays for accordion effect (staggered entrance) in milliseconds
const ACCORDION_DELAY = 450 // delay between each panel

const sqlDelayMs = computed(() => {
  if (hasShownSql.value) return 0
  return 0 // SQL is always first
})
const debuggerDelayMs = computed(() => {
  if (hasShownDebugger.value) return 0
  // If SQL is also appearing for first time, stagger this panel
  if (showSql.value && !hasShownSql.value) return ACCORDION_DELAY
  return 0
})
const pailDelayMs = computed(() => {
  if (hasShownPail.value) return 0
  // Stagger based on how many other panels are also appearing for first time
  let delay = 0
  if (showSql.value && !hasShownSql.value) delay += ACCORDION_DELAY
  if (showDebugger.value && !hasShownDebugger.value) delay += ACCORDION_DELAY
  return delay
})

// JavaScript transition hooks for accordion effect
function onBeforeEnterSql(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${sqlDelayMs.value}ms`
}
function onAfterEnterSql(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

function onBeforeEnterDebugger(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${debuggerDelayMs.value}ms`
}
function onAfterEnterDebugger(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

function onBeforeEnterPail(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${pailDelayMs.value}ms`
}
function onAfterEnterPail(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

// Check if there's any data to clear
const hasDataToClear = computed(() => {
  return !!(
    activeTab.value?.output ||
    (activeTab.value?.sqlQueries?.length ?? 0) > 0 ||
    debuggerStore.eventCount > 0 ||
    pailStore.logCount > 0 ||
    httpStore.requestCount > 0
  )
})

// Compute output width (remaining space after other panels)
const outputWidth = computed(() => {
  const sqlWidth = showSql.value ? sqlPanelWidth.value : 0
  const debuggerWidth = showDebugger.value ? debuggerPanelWidth.value : 0
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  return 100 - codeWidth.value - sqlWidth - debuggerWidth - pailWidth
})

function startResize(e: MouseEvent) {
  isResizing.value = true
  document.addEventListener('mousemove', onResize)
  document.addEventListener('mouseup', stopResize)
  e.preventDefault()
}

function onResize(e: MouseEvent) {
  if (!isResizing.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const newPosition = ((e.clientX - rect.left) / rect.width) * 100
  // Ensure code panel stays within bounds and leaves room for output
  const maxCodeWidth = 100 - MIN_PANEL_WIDTH -
    (showSql.value ? sqlPanelWidth.value : 0) -
    (showDebugger.value ? debuggerPanelWidth.value : 0) -
    (showPail.value ? pailPanelWidth.value : 0)
  codeWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxCodeWidth, newPosition))
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
}

function startResizeSql(e: MouseEvent) {
  isResizingSql.value = true
  document.addEventListener('mousemove', onResizeSql)
  document.addEventListener('mouseup', stopResizeSql)
  e.preventDefault()
}

function onResizeSql(e: MouseEvent) {
  if (!isResizingSql.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from right edge (accounting for Debugger and Pail panels)
  const debuggerWidth = showDebugger.value ? debuggerPanelWidth.value : 0
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - debuggerWidth - pailWidth
  // Ensure SQL panel stays within bounds
  const maxSqlWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - debuggerWidth - pailWidth
  sqlPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxSqlWidth, newWidth))
}

function stopResizeSql() {
  isResizingSql.value = false
  document.removeEventListener('mousemove', onResizeSql)
  document.removeEventListener('mouseup', stopResizeSql)
}

function startResizeDebugger(e: MouseEvent) {
  isResizingDebugger.value = true
  document.addEventListener('mousemove', onResizeDebugger)
  document.addEventListener('mouseup', stopResizeDebugger)
  e.preventDefault()
}

function onResizeDebugger(e: MouseEvent) {
  if (!isResizingDebugger.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from right edge (accounting for Pail panel)
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - pailWidth
  // Ensure Debugger panel stays within bounds
  const sqlWidth = showSql.value ? sqlPanelWidth.value : 0
  const maxDebuggerWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - sqlWidth - pailWidth
  debuggerPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxDebuggerWidth, newWidth))
}

function stopResizeDebugger() {
  isResizingDebugger.value = false
  document.removeEventListener('mousemove', onResizeDebugger)
  document.removeEventListener('mouseup', stopResizeDebugger)
}

function startResizePail(e: MouseEvent) {
  isResizingPail.value = true
  document.addEventListener('mousemove', onResizePail)
  document.addEventListener('mouseup', stopResizePail)
  e.preventDefault()
}

function onResizePail(e: MouseEvent) {
  if (!isResizingPail.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from right edge
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  // Ensure Pail panel stays within bounds
  const sqlWidth = showSql.value ? sqlPanelWidth.value : 0
  const debuggerWidth = showDebugger.value ? debuggerPanelWidth.value : 0
  const maxPailWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - sqlWidth - debuggerWidth
  pailPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxPailWidth, posFromRight))
}

function stopResizePail() {
  isResizingPail.value = false
  document.removeEventListener('mousemove', onResizePail)
  document.removeEventListener('mouseup', stopResizePail)
}

const activeTab = computed(() => tabStore.activeTab)

// Watch panels to track when they've been shown (for accordion animation)
watch(showSql, (visible) => {
  if (visible && !hasShownSql.value) {
    hasShownSql.value = true
  }
})

watch(showDebugger, (visible) => {
  if (visible && !hasShownDebugger.value) {
    hasShownDebugger.value = true
  }
})

watch(showPail, (visible) => {
  if (visible && !hasShownPail.value) {
    hasShownPail.value = true
  }
})

// Create initial tab when project is selected and load saved code
watch(
  () => projectStore.activeProject,
  async (project) => {
    if (project) {
      // Clear all panel data when switching projects
      if (activeTab.value) {
        clearOutput(activeTab.value.id) // Clears output and SQL queries
      }
      httpStore.clearRequests()
      debuggerStore.clearEvents()
      pailStore.clearLogs()
      // Reset accordion animation tracking
      hasShownSql.value = false
      hasShownDebugger.value = false
      hasShownPail.value = false

      const existingTabs = tabStore.tabsForProject(project.id)
      if (existingTabs.length === 0) {
        tabStore.createTab(project.id)
      } else {
        // Select first tab if none selected
        if (!tabStore.activeTabId || !existingTabs.find(t => t.id === tabStore.activeTabId)) {
          tabStore.setActiveTab(existingTabs[0].id)
        }
      }

      // Load saved editor state
      try {
        const savedState = await window.electronAPI.getEditorState(project.id)
        if (savedState?.code && tabStore.activeTab) {
          tabStore.updateTabCode(tabStore.activeTab.id, savedState.code)
        }
      } catch (e) {
        console.error('Failed to load editor state:', e)
      }

      // Load history
      historyStore.loadHistory(project.id)
    }
  },
  { immediate: true }
)

// Save code to persistence when it changes (debounced)
let saveTimeout: ReturnType<typeof setTimeout> | null = null
watch(
  () => activeTab.value?.code,
  (code) => {
    if (code !== undefined && projectStore.activeProject) {
      if (saveTimeout) clearTimeout(saveTimeout)
      saveTimeout = setTimeout(() => {
        window.electronAPI.saveEditorState(projectStore.activeProject!.id, code)
      }, 1000)
    }
  }
)

function handleCodeChange(code: string) {
  if (activeTab.value) {
    tabStore.updateTabCode(activeTab.value.id, code)
  }
}

async function handleExecute() {
  if (activeTab.value) {
    await execute(activeTab.value.id)
  }
}

function handleClear() {
  if (activeTab.value) {
    clearOutput(activeTab.value.id)
  }
  // Also clear all panel data
  httpStore.clearRequests()
  debuggerStore.clearEvents()
  pailStore.clearLogs()
  // Note: Don't reset hasShown* flags - panels stay open until manually closed
}

function handleToggleSql() {
  if (activeTab.value) {
    tabStore.toggleSqlPanel(activeTab.value.id)
  }
}

function handleCloseSqlPanel() {
  if (activeTab.value) {
    tabStore.setSqlPanelVisible(activeTab.value.id, false)
  }
  // Reset so panel won't auto-reopen until new data arrives
  hasShownSql.value = false
}

async function handleToggleDebugger() {
  // If trying to enable debugger and packages not installed, show modal
  if (!debuggerStore.isListening && !debuggerStore.isInstalled) {
    debuggerStore.openInstallModal()
    return
  }
  await toggleServer()
}

function handleCloseDebuggerPanel() {
  debuggerStore.setPanelVisible(false)
  // Reset so panel won't auto-reopen until new data arrives
  hasShownDebugger.value = false
}

async function handleTogglePail() {
  await togglePail()
}

function handleClosePailPanel() {
  pailStore.setPanelVisible(false)
  // Reset so panel won't auto-reopen until new data arrives
  hasShownPail.value = false
}

function handleToggleHttp() {
  httpStore.toggleEnabled()
}

function insertCode(code: string) {
  if (activeTab.value) {
    const currentCode = activeTab.value.code
    const newCode = currentCode ? currentCode + '\n' + code : code
    tabStore.updateTabCode(activeTab.value.id, newCode)
  }
}

// Listen for menu execute command (Cmd+R)
let unsubscribeExecute: (() => void) | null = null

onMounted(() => {
  unsubscribeExecute = window.electronAPI.onMenuExecute(() => {
    handleExecute()
  })
})

onUnmounted(() => {
  unsubscribeExecute?.()
})

// Expose insertCode method to parent
defineExpose({
  insertCode
})
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden theme-bg-primary">
    <!-- Toolbar -->
    <div class="flex items-center justify-between px-3 py-2 theme-bg-primary border-b theme-border">
      <!-- Left: Environment Badge -->
      <div class="flex items-center">
        <div
          class="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide"
          :class="isProduction
            ? 'bg-red-500/20 text-red-400 border border-red-500/30'
            : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'"
          :title="projectPath"
        >
          <span
            class="w-2 h-2 rounded-full"
            :class="isProduction ? 'bg-red-400' : 'bg-emerald-400'"
          ></span>
          {{ envLabel }}
        </div>
      </div>

      <!-- Center: Panel Mode Toggle -->
      <div class="flex items-center rounded-md border overflow-hidden" style="border-color: var(--border-color)">
        <button
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold transition-colors"
          :class="panelModeStore.isDynamic
            ? 'theme-accent-bg'
            : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'"
          :style="panelModeStore.isDynamic ? { color: 'var(--accent-text)' } : {}"
          @click="panelModeStore.setMode('dynamic')"
          title="Dynamic: Panels open when data arrives"
        >
          <Zap class="w-3.5 h-3.5" />
          Dynamic
        </button>
        <div class="w-px h-5 theme-border-bg"></div>
        <button
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold transition-colors"
          :class="panelModeStore.isStatic
            ? 'theme-accent-bg'
            : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'"
          :style="panelModeStore.isStatic ? { color: 'var(--accent-text)' } : {}"
          @click="panelModeStore.setMode('static')"
          title="Static: All panels always visible"
        >
          <LayoutGrid class="w-3.5 h-3.5" />
          Static
        </button>
      </div>

      <!-- Right: Clear and Run buttons -->
      <div class="flex gap-2 flex-shrink-0">
        <button
          class="btn btn-ghost text-sm"
          @click="handleClear"
          :disabled="!hasDataToClear"
        >
          <Trash2 class="w-3.5 h-3.5" />
          Clear
        </button>
        <button
          class="btn btn-primary text-sm"
          @click="handleExecute"
          :disabled="!activeTab?.code.trim() || activeTab?.isExecuting"
        >
          <Loader2 v-if="activeTab?.isExecuting" class="w-3.5 h-3.5 animate-spin" />
          <Play v-else class="w-3.5 h-3.5" />
          {{ activeTab?.isExecuting ? 'Running...' : 'Run' }}
        </button>
      </div>
    </div>

    <!-- Split Pane Editor -->
    <div
      v-if="activeTab"
      ref="containerRef"
      class="flex-1 flex overflow-hidden"
      :class="{ 'select-none': isResizing || isResizingSql || isResizingDebugger || isResizingPail }"
    >
      <!-- Code Editor Pane -->
      <div
        class="h-full overflow-hidden flex-shrink-0"
        :style="{ width: `${codeWidth}%` }"
      >
        <div class="h-full flex flex-col min-h-0 theme-bg-secondary">
          <div class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border flex-shrink-0">
            <!-- Left: Code label -->
            <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Code</span>

            <!-- Center: Listening toggles -->
            <div class="flex items-center gap-3">
              <span class="text-xs font-medium theme-text-muted">Listening:</span>

              <!-- SQL Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="activeTab?.showSqlPanel ? 'theme-accent-bg' : 'theme-bg-tertiary group-hover:theme-bg-hover'"
                  @click="handleToggleSql"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="activeTab?.showSqlPanel ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="activeTab?.showSqlPanel ? 'theme-accent' : 'theme-text-muted'">
                  SQL
                  <span v-if="(activeTab?.sqlQueries?.length ?? 0) > 0" class="text-[10px] theme-text-secondary">({{ activeTab?.sqlQueries?.length }})</span>
                </span>
              </label>

              <!-- Debugger Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="debuggerStore.isListening ? 'theme-accent-bg' : 'theme-bg-tertiary group-hover:theme-bg-hover'"
                  @click="handleToggleDebugger"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="debuggerStore.isListening ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="debuggerStore.isListening ? 'theme-accent' : 'theme-text-muted'">
                  Debugger
                  <span v-if="debuggerStore.eventCount > 0" class="text-[10px] theme-text-secondary">({{ debuggerStore.eventCount }})</span>
                </span>
              </label>

              <!-- Pail/Logs Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="pailStore.isEnabled ? 'theme-accent-bg' : 'theme-bg-tertiary group-hover:theme-bg-hover'"
                  @click="handleTogglePail"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="pailStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="pailStore.isEnabled ? 'theme-accent' : 'theme-text-muted'">
                  Logs
                  <span v-if="pailStore.logCount > 0" class="text-[10px] theme-text-secondary">({{ pailStore.logCount }})</span>
                </span>
              </label>

              <!-- HTTP Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="httpStore.isEnabled ? 'theme-accent-bg' : 'theme-bg-tertiary group-hover:theme-bg-hover'"
                  @click="handleToggleHttp"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="httpStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="httpStore.isEnabled ? 'theme-accent' : 'theme-text-muted'">
                  HTTP
                  <span v-if="httpStore.requestCount > 0" class="text-[10px] theme-text-secondary">({{ httpStore.requestCount }})</span>
                </span>
              </label>
            </div>

            <!-- Right: History button -->
            <button
              class="w-6 h-6 flex items-center justify-center rounded transition-colors relative"
              :class="historyStore.isModalOpen
                ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'"
              @click="historyStore.toggleModal"
              title="View run history"
            >
              <History class="w-3.5 h-3.5" />
              <span
                v-if="historyStore.entries.length > 0"
                class="absolute -top-1 -right-1 w-3.5 h-3.5 flex items-center justify-center text-[9px] font-bold rounded-full bg-amber-500 text-black"
              >
                {{ historyStore.entries.length }}
              </span>
            </button>
          </div>
          <div class="flex-1 min-h-0 overflow-hidden">
            <CodeEditor
              :model-value="activeTab.code"
              @update:model-value="handleCodeChange"
              @execute="handleExecute"
            />
          </div>
        </div>
      </div>

      <!-- Resize Handle -->
      <div
        class="w-1 theme-border-bg hover:bg-amber-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
        @mousedown="startResize"
      >
        <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-amber-400/20"></div>
      </div>

      <!-- Output Pane (with HTTP split) -->
      <div
        class="h-full overflow-hidden flex-shrink-0"
        :style="{ width: `${outputWidth}%` }"
      >
        <OutputContainer
          :output="activeTab.output"
          :output-format="activeTab.outputFormat"
        />
      </div>

      <!-- SQL Panel (slides in from right) -->
      <Transition
        name="slide"
        @before-enter="onBeforeEnterSql"
        @after-enter="onAfterEnterSql"
      >
        <template v-if="showSql">
          <!-- SQL Panel Resize Handle -->
          <div
            class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeSql"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition
        name="slide"
        @before-enter="onBeforeEnterSql"
        @after-enter="onAfterEnterSql"
      >
        <div
          v-if="showSql"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${sqlPanelWidth}%` }"
        >
          <SQLPanel
            :queries="activeTab.sqlQueries"
            @close="handleCloseSqlPanel"
          />
        </div>
      </Transition>

      <!-- Debugger Panel (slides in from right) -->
      <Transition
        name="slide"
        @before-enter="onBeforeEnterDebugger"
        @after-enter="onAfterEnterDebugger"
      >
        <template v-if="showDebugger">
          <!-- Debugger Panel Resize Handle -->
          <div
            class="w-1 theme-border-bg hover:bg-emerald-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeDebugger"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-emerald-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition
        name="slide"
        @before-enter="onBeforeEnterDebugger"
        @after-enter="onAfterEnterDebugger"
      >
        <div
          v-if="showDebugger"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${debuggerPanelWidth}%` }"
        >
          <DebuggerPanel @close="handleCloseDebuggerPanel" />
        </div>
      </Transition>

      <!-- Pail Panel (slides in from right) -->
      <Transition
        name="slide"
        @before-enter="onBeforeEnterPail"
        @after-enter="onAfterEnterPail"
      >
        <template v-if="showPail">
          <!-- Pail Panel Resize Handle -->
          <div
            class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizePail"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition
        name="slide"
        @before-enter="onBeforeEnterPail"
        @after-enter="onAfterEnterPail"
      >
        <div
          v-if="showPail"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${pailPanelWidth}%` }"
        >
          <PailPanel @close="handleClosePailPanel" />
        </div>
      </Transition>
    </div>

    <!-- Empty State -->
    <div v-else class="flex-1 flex items-center justify-center theme-text-muted">
      <p>Select a project to start coding</p>
    </div>

    <!-- History Modal -->
    <HistoryModal />
    <DebuggerInstallModal />
  </div>
</template>

<style scoped>
.slide-enter-active {
  transition: transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, opacity;
}

.slide-leave-active {
  transition: transform 0.2s ease-out, opacity 0.2s ease-out;
}

.slide-enter-from {
  transform: translateX(40%);
  opacity: 0;
}

.slide-leave-to {
  transform: translateX(100%);
  opacity: 0;
}
</style>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useTabStore } from '../../stores/tabStore'
import { useFileStore } from '../../stores/fileStore'
import { useTinker } from '../../composables/useTinker'
import CodeEditor from './CodeEditor.vue'
import OutputPanel from './OutputPanel.vue'
import DataPanel from './DataPanel.vue'
import EventsPanel from './EventsPanel.vue'
import HistoryModal from './HistoryModal.vue'
import DebuggerInstallModal from './DebuggerInstallModal.vue'
import InfoModal from '../UI/InfoModal.vue'
import AIAssistantPanel from './AIAssistantPanel.vue'
import FileTabs from '../Tabs/FileTabs.vue'
import { Play, Trash2, PanelsLeftBottom, History, Loader2, Save, Info, Bot } from 'lucide-vue-next'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useDebugger } from '../../composables/useDebugger'
import { usePailStore } from '../../stores/pailStore'
import { usePail } from '../../composables/usePail'
import { useHttpStore } from '../../stores/httpStore'
import { useHistoryStore } from '../../stores/historyStore'

const emit = defineEmits<{
  (e: 'openFileSearch'): void
}>()

const projectStore = useProjectStore()
const tabStore = useTabStore()
const fileStore = useFileStore()
const debuggerStore = useDebuggerStore()
const pailStore = usePailStore()
const httpStore = useHttpStore()
const historyStore = useHistoryStore()

// Computed for file editing mode
const isFileEditMode = computed(() => !!fileStore.activeFileId)
const activeOpenFile = computed(() => fileStore.activeFile)
const { toggleServer } = useDebugger()
const { toggle: togglePail } = usePail(() => projectPath.value)

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, clearOutput } = useTinker(() => projectPath.value)

// Environment badge
const projectEnv = ref<string>('unknown')

// Info modal
const showInfo = ref(false)

// AI Assistant panel
const showAIAssistant = ref(true) // Default to visible for testing

// Loading overlay for project transitions
const isLoadingProject = ref(false)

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
watch(
  projectPath,
  () => {
    loadProjectEnv()
    checkDebuggerInstallation()
  },
  { immediate: true }
)

const isProduction = computed(() => projectEnv.value === 'production')
const envLabel = computed(() => projectEnv.value.toUpperCase())

// Resizable split pane - all values in percentages
// Default: Code 40%, Output 30%, Data 15%, Events 15%
const codeWidth = ref(40)
const aiPanelWidth = ref(25)
const dataPanelWidth = ref(15)
const eventsPanelWidth = ref(15)
const isResizing = ref(false)
const isResizingAI = ref(false)
const isResizingData = ref(false)
const isResizingEvents = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

const MIN_PANEL_WIDTH = 10 // minimum percentage

// Computed panel visibility - show when they have data or were previously shown
const showData = computed(() => {
  const hasSqlData = (activeTab.value?.sqlQueries?.length ?? 0) > 0
  const hasHttpData = httpStore.requestCount > 0
  return hasSqlData || hasHttpData || hasShownData.value
})

const showEvents = computed(() => {
  return debuggerStore.eventCount > 0 || pailStore.logCount > 0 || hasShownEvents.value
})

// Track first-time visibility for accordion animation
const hasShownData = ref(false)
const hasShownEvents = ref(false)

// Computed delays for accordion effect (staggered entrance)
const ACCORDION_DELAY = 450

const dataDelayMs = computed(() => {
  if (hasShownData.value) return 0
  return 0 // Data panel is always first
})

const eventsDelayMs = computed(() => {
  if (hasShownEvents.value) return 0
  if (showData.value && !hasShownData.value) return ACCORDION_DELAY
  return 0
})

// JavaScript transition hooks for accordion effect
function onBeforeEnterData(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${dataDelayMs.value}ms`
}
function onAfterEnterData(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

function onBeforeEnterEvents(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${eventsDelayMs.value}ms`
}
function onAfterEnterEvents(el: Element) {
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
  const dataWidth = showData.value ? dataPanelWidth.value : 0
  const eventsWidth = showEvents.value ? eventsPanelWidth.value : 0
  return 100 - codeWidth.value - dataWidth - eventsWidth
})

// Code ↔ Output resize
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
  const maxCodeWidth =
    100 -
    MIN_PANEL_WIDTH -
    (showData.value ? dataPanelWidth.value : 0) -
    (showEvents.value ? eventsPanelWidth.value : 0)
  codeWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxCodeWidth, newPosition))
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
}

// Code ↔ AI resize
function startResizeAI(e: MouseEvent) {
  isResizingAI.value = true
  document.addEventListener('mousemove', onResizeAI)
  document.addEventListener('mouseup', stopResizeAI)
  e.preventDefault()
}

function onResizeAI(e: MouseEvent) {
  if (!isResizingAI.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const posFromLeft = ((e.clientX - rect.left) / rect.width) * 100
  const newWidth = posFromLeft - codeWidth.value
  const maxAIWidth =
    100 -
    codeWidth.value -
    MIN_PANEL_WIDTH -
    (showData.value ? dataPanelWidth.value : 0) -
    (showEvents.value ? eventsPanelWidth.value : 0)
  aiPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxAIWidth, newWidth))
}

function stopResizeAI() {
  isResizingAI.value = false
  document.removeEventListener('mousemove', onResizeAI)
  document.removeEventListener('mouseup', stopResizeAI)
}

// Output ↔ Data resize
function startResizeData(e: MouseEvent) {
  isResizingData.value = true
  document.addEventListener('mousemove', onResizeData)
  document.addEventListener('mouseup', stopResizeData)
  e.preventDefault()
}

function onResizeData(e: MouseEvent) {
  if (!isResizingData.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const eventsWidth = showEvents.value ? eventsPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - eventsWidth
  const maxDataWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - eventsWidth
  dataPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxDataWidth, newWidth))
}

function stopResizeData() {
  isResizingData.value = false
  document.removeEventListener('mousemove', onResizeData)
  document.removeEventListener('mouseup', stopResizeData)
}

// Data ↔ Events resize
function startResizeEvents(e: MouseEvent) {
  isResizingEvents.value = true
  document.addEventListener('mousemove', onResizeEvents)
  document.addEventListener('mouseup', stopResizeEvents)
  e.preventDefault()
}

function onResizeEvents(e: MouseEvent) {
  if (!isResizingEvents.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const dataWidth = showData.value ? dataPanelWidth.value : 0
  const maxEventsWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - dataWidth
  eventsPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxEventsWidth, posFromRight))
}

function stopResizeEvents() {
  isResizingEvents.value = false
  document.removeEventListener('mousemove', onResizeEvents)
  document.removeEventListener('mouseup', stopResizeEvents)
}

// Optimize panels: cap side panels at 350px, allocate 60% to editor, 40% to output
function optimizePanels() {
  if (!containerRef.value) return

  const containerWidth = containerRef.value.getBoundingClientRect().width
  const maxPanelPx = 350
  const maxPanelPercent = (maxPanelPx / containerWidth) * 100

  // Cap side panels at 350px
  if (showAIAssistant.value) {
    aiPanelWidth.value = Math.min(aiPanelWidth.value, maxPanelPercent)
  }
  if (showData.value) {
    dataPanelWidth.value = Math.min(dataPanelWidth.value, maxPanelPercent)
  }
  if (showEvents.value) {
    eventsPanelWidth.value = Math.min(eventsPanelWidth.value, maxPanelPercent)
  }

  // Calculate remaining space
  const aiWidth = showAIAssistant.value ? aiPanelWidth.value : 0
  const dataWidth = showData.value ? dataPanelWidth.value : 0
  const eventsWidth = showEvents.value ? eventsPanelWidth.value : 0
  const remaining = 100 - aiWidth - dataWidth - eventsWidth

  // 60% code, 40% output (output is flex-1 so automatic)
  codeWidth.value = remaining * 0.6
}

const activeTab = computed(() => tabStore.activeTab)

// Watch panels to track when they've been shown (for accordion animation)
// and optimize layout when panels open/close
watch(showData, (visible) => {
  if (visible && !hasShownData.value) {
    hasShownData.value = true
  }
  // Optimize layout when panel visibility changes
  nextTick(() => optimizePanels())
})

watch(showEvents, (visible) => {
  if (visible && !hasShownEvents.value) {
    hasShownEvents.value = true
  }
  // Optimize layout when panel visibility changes
  nextTick(() => optimizePanels())
})

// Optimize layout when AI panel is toggled
watch(showAIAssistant, () => {
  nextTick(() => optimizePanels())
})

// Create initial tab when project is selected and load saved code
watch(
  () => projectStore.activeProject,
  async (project) => {
    if (project) {
      // Show loading overlay to hide layout shift
      isLoadingProject.value = true
      const loadingStart = Date.now()

      // Clear all panel data when switching projects
      if (activeTab.value) {
        clearOutput(activeTab.value.id)
      }
      httpStore.clearRequests()
      debuggerStore.clearEvents()
      pailStore.clearLogs()
      // Reset accordion animation tracking
      hasShownData.value = false
      hasShownEvents.value = false

      const existingTabs = tabStore.tabsForProject(project.id)
      if (existingTabs.length === 0) {
        tabStore.createTab(project.id)
      } else {
        if (!tabStore.activeTabId || !existingTabs.find((t) => t.id === tabStore.activeTabId)) {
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

      // Optimize panel layout after project loads
      nextTick(() => {
        optimizePanels()

        // Hide loading overlay after minimum 500ms
        const elapsed = Date.now() - loadingStart
        const remaining = Math.max(0, 500 - elapsed)
        setTimeout(() => {
          isLoadingProject.value = false
        }, remaining)
      })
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
  httpStore.clearRequests()
  debuggerStore.clearEvents()
  pailStore.clearLogs()
}

function handleToggleSql() {
  if (activeTab.value) {
    tabStore.toggleSqlPanel(activeTab.value.id)
  }
}

async function handleToggleDebugger() {
  if (!debuggerStore.isListening && !debuggerStore.isInstalled) {
    debuggerStore.openInstallModal()
    return
  }
  await toggleServer()
}

async function handleTogglePail() {
  await togglePail()
}

function handleToggleHttp() {
  httpStore.toggleEnabled()
}

function handleCloseDataPanel() {
  // Clear all data so the panel actually closes
  if (activeTab.value) {
    tabStore.clearSqlQueries(activeTab.value.id)
  }
  httpStore.clearRequests()
  hasShownData.value = false
}

function handleCloseEventsPanel() {
  // Clear all data so the panel actually closes
  debuggerStore.clearEvents()
  pailStore.clearLogs()
  hasShownEvents.value = false
}

function insertCode(code: string) {
  if (activeTab.value) {
    const currentCode = activeTab.value.code
    const newCode = currentCode ? currentCode + '\n' + code : code
    tabStore.updateTabCode(activeTab.value.id, newCode)
  }
}

// File editing handlers
function handleFileContentChange(content: string) {
  if (fileStore.activeFileId) {
    fileStore.updateFileContent(fileStore.activeFileId, content)
  }
}

async function handleFileSave() {
  if (fileStore.activeFileId) {
    await fileStore.saveFile(fileStore.activeFileId)
  }
}

// Switch back to Tinker mode (deselect file)
function handleBackToTinker() {
  fileStore.clearActiveFile()
}

// Listen for menu execute command (Cmd+R)
let unsubscribeExecute: (() => void) | null = null
let unsubscribeShowShortcuts: (() => void) | null = null

onMounted(() => {
  unsubscribeExecute = window.electronAPI.onMenuExecute(() => {
    handleExecute()
  })
  unsubscribeShowShortcuts = window.electronAPI.onMenuShowShortcuts(() => {
    showInfo.value = true
  })
})

onUnmounted(() => {
  unsubscribeExecute?.()
  unsubscribeShowShortcuts?.()
})

defineExpose({
  insertCode
})
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden theme-bg-primary relative">
    <!-- Loading overlay for project transitions -->
    <Transition name="fade">
      <div
        v-if="isLoadingProject"
        class="absolute inset-0 z-50 flex items-center justify-center theme-bg-primary"
      >
        <div class="flex flex-col items-center gap-3">
          <Loader2 class="w-8 h-8 animate-spin text-accent" />
          <span class="text-sm theme-text-muted">Loading project...</span>
        </div>
      </div>
    </Transition>

    <!-- Toolbar -->
    <div class="flex items-center justify-between px-3 py-2 theme-bg-primary border-b theme-border">
      <!-- Left: Environment Badge -->
      <div class="flex items-center">
        <div
          class="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide"
          :class="
            isProduction
              ? 'bg-red-500/20 text-red-400 border border-red-500/30'
              : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
          "
          :title="projectPath"
        >
          <span
            class="w-2 h-2 rounded-full"
            :class="isProduction ? 'bg-red-400' : 'bg-emerald-400'"
          ></span>
          {{ envLabel }}
        </div>
      </div>

      <!-- Center: Optimize Panels Button -->
      <button
        class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md border theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
        style="border-color: var(--border-color)"
        @click="optimizePanels"
        title="Optimize panel sizes (350px max for side panels, 60/40 editor/output)"
      >
        <PanelsLeftBottom class="w-3.5 h-3.5" />
        Optimize
      </button>

      <!-- Right: Clear and Run buttons (Tinker mode) / Save button (File mode) -->
      <div class="flex gap-2 flex-shrink-0">
        <template v-if="isFileEditMode">
          <button
            class="btn btn-primary text-sm"
            @click="handleFileSave"
            :disabled="!activeOpenFile?.isDirty"
          >
            <Save class="w-3.5 h-3.5" />
            {{ activeOpenFile?.isDirty ? 'Save' : 'Saved' }}
          </button>
        </template>
        <template v-else>
          <button
            class="px-2 py-1 text-xs theme-text-muted hover:text-blue-400 transition-colors"
            @click="showInfo = true"
            title="App info & shortcuts"
          >
            <Info class="w-3.5 h-3.5" />
          </button>
          <button class="btn btn-danger text-sm" @click="handleClear" :disabled="!hasDataToClear">
            <Trash2 class="w-3.5 h-3.5" />
            Clear
          </button>
          <button
            class="btn btn-success text-sm"
            @click="handleExecute"
            :disabled="!activeTab?.code.trim() || activeTab?.isExecuting"
          >
            <Loader2 v-if="activeTab?.isExecuting" class="w-3.5 h-3.5 animate-spin" />
            <Play v-else class="w-3.5 h-3.5" />
            {{ activeTab?.isExecuting ? 'Running...' : 'Run' }}
          </button>
        </template>
      </div>
    </div>

    <!-- File Tabs (shown when files are open) -->
    <FileTabs />

    <!-- Split Pane Editor -->
    <div
      v-if="activeTab || isFileEditMode"
      ref="containerRef"
      class="flex-1 flex overflow-hidden relative"
      :class="{ 'select-none': isResizing || isResizingAI || isResizingData || isResizingEvents }"
    >
      <!-- Code Editor Pane -->
      <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${codeWidth}%` }">
        <div class="h-full flex flex-col min-h-0 theme-bg-secondary">
          <div
            class="flex items-center justify-between theme-bg-primary border-b theme-border flex-shrink-0"
            :class="isFileEditMode ? '' : 'px-3 py-1.5'"
          >
            <!-- Left: Code/File label -->
            <template v-if="isFileEditMode">
              <div class="flex items-center flex-1">
                <button
                  class="text-xs font-medium px-4 py-1.5 theme-accent-bg hover:brightness-110 transition-all self-stretch"
                  style="color: var(--accent-text)"
                  @click="handleBackToTinker"
                  title="Back to Tinker"
                >
                  ← Tinker
                </button>
                <div class="flex items-center gap-2 px-3">
                  <span class="text-xs font-medium theme-text-primary">{{
                    activeOpenFile?.name
                  }}</span>
                  <span v-if="activeOpenFile?.isDirty" class="text-amber-400 text-xs">●</span>
                </div>
              </div>
            </template>
            <span v-else class="text-xs font-medium theme-text-muted uppercase tracking-wider"
              >Code</span
            >

            <!-- Center: Listening toggles (only for Tinker mode) -->
            <div v-if="!isFileEditMode" class="flex items-center gap-3">
              <span class="text-xs font-medium theme-text-muted">Listening:</span>

              <!-- SQL Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="
                    activeTab?.showSqlPanel
                      ? 'theme-accent-bg'
                      : 'theme-bg-tertiary group-hover:theme-bg-hover'
                  "
                  @click="handleToggleSql"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="activeTab?.showSqlPanel ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span
                  class="text-xs font-medium"
                  :class="activeTab?.showSqlPanel ? 'theme-accent' : 'theme-text-muted'"
                >
                  SQL
                  <span
                    v-if="(activeTab?.sqlQueries?.length ?? 0) > 0"
                    class="text-[10px] theme-text-secondary"
                    >({{ activeTab?.sqlQueries?.length }})</span
                  >
                </span>
              </label>

              <!-- HTTP Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="
                    httpStore.isEnabled
                      ? 'theme-accent-bg'
                      : 'theme-bg-tertiary group-hover:theme-bg-hover'
                  "
                  @click="handleToggleHttp"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="httpStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span
                  class="text-xs font-medium"
                  :class="httpStore.isEnabled ? 'theme-accent' : 'theme-text-muted'"
                >
                  HTTP
                  <span v-if="httpStore.requestCount > 0" class="text-[10px] theme-text-secondary"
                    >({{ httpStore.requestCount }})</span
                  >
                </span>
              </label>

              <div class="w-px h-4 theme-border-bg"></div>

              <!-- Debugger Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="
                    debuggerStore.isListening
                      ? 'theme-accent-bg'
                      : 'theme-bg-tertiary group-hover:theme-bg-hover'
                  "
                  @click="handleToggleDebugger"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="debuggerStore.isListening ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span
                  class="text-xs font-medium"
                  :class="debuggerStore.isListening ? 'theme-accent' : 'theme-text-muted'"
                >
                  Debugger
                  <span v-if="debuggerStore.eventCount > 0" class="text-[10px] theme-text-secondary"
                    >({{ debuggerStore.eventCount }})</span
                  >
                </span>
              </label>

              <!-- Pail/Logs Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="
                    pailStore.isEnabled
                      ? 'theme-accent-bg'
                      : 'theme-bg-tertiary group-hover:theme-bg-hover'
                  "
                  @click="handleTogglePail"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="pailStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span
                  class="text-xs font-medium"
                  :class="pailStore.isEnabled ? 'theme-accent' : 'theme-text-muted'"
                >
                  Logs
                  <span v-if="pailStore.logCount > 0" class="text-[10px] theme-text-secondary"
                    >({{ pailStore.logCount }})</span
                  >
                </span>
              </label>
            </div>

            <!-- Right: History button (Tinker mode) or Save button (File mode) -->
            <template v-if="isFileEditMode">
              <button
                class="text-xs px-2 py-1 rounded transition-colors"
                :class="
                  activeOpenFile?.isDirty
                    ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                    : 'theme-text-muted'
                "
                :disabled="!activeOpenFile?.isDirty"
                @click="handleFileSave"
                title="Save file (Cmd+S)"
              >
                Save
              </button>
            </template>
            <button
              v-else
              class="w-6 h-6 flex items-center justify-center rounded transition-colors relative"
              :class="
                historyStore.isModalOpen
                  ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                  : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
              "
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
            <!-- File Editor (when file is active) -->
            <CodeEditor
              v-if="isFileEditMode && activeOpenFile"
              key="file-editor"
              :model-value="activeOpenFile.content"
              :language="activeOpenFile.language"
              @update:model-value="handleFileContentChange"
              @save="handleFileSave"
              @open-file-search="emit('openFileSearch')"
            />
            <!-- Tinker Editor (default) -->
            <CodeEditor
              v-else-if="activeTab"
              key="tinker-editor"
              :model-value="activeTab.code"
              @update:model-value="handleCodeChange"
              @execute="handleExecute"
              @open-file-search="emit('openFileSearch')"
            />
          </div>
        </div>
      </div>

      <!-- Resize Handle (Code ↔ AI/Output) -->
      <div
        class="w-1 theme-border-bg hover:bg-amber-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
        @mousedown="startResize"
      >
        <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-amber-400/20"></div>
      </div>

      <!-- AI Assistant Panel (between code and output) -->
      <template v-if="showAIAssistant">
        <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${aiPanelWidth}%` }">
          <AIAssistantPanel :show="showAIAssistant" @close="showAIAssistant = false" />
        </div>

        <!-- Resize Handle (AI ↔ Output) -->
        <div
          class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
          @mousedown="startResizeAI"
        >
          <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
        </div>
      </template>

      <!-- Output Pane -->
      <div class="h-full overflow-hidden flex-1 min-w-0">
        <OutputPanel
          :output="activeTab?.output || ''"
          :output-format="activeTab?.outputFormat || 'plain'"
        />
      </div>

      <!-- Data Panel (SQL + HTTP) -->
      <Transition name="slide" @before-enter="onBeforeEnterData" @after-enter="onAfterEnterData">
        <template v-if="showData">
          <!-- Data Panel Resize Handle -->
          <div
            class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeData"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition name="slide" @before-enter="onBeforeEnterData" @after-enter="onAfterEnterData">
        <div
          v-if="showData"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${dataPanelWidth}%` }"
        >
          <DataPanel :queries="activeTab?.sqlQueries || []" @close="handleCloseDataPanel" />
        </div>
      </Transition>

      <!-- Events Panel (Debugger + Pail) -->
      <Transition
        name="slide"
        @before-enter="onBeforeEnterEvents"
        @after-enter="onAfterEnterEvents"
      >
        <template v-if="showEvents">
          <!-- Events Panel Resize Handle -->
          <div
            class="w-1 theme-border-bg hover:bg-emerald-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeEvents"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-emerald-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition
        name="slide"
        @before-enter="onBeforeEnterEvents"
        @after-enter="onAfterEnterEvents"
      >
        <div
          v-if="showEvents"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${eventsPanelWidth}%` }"
        >
          <EventsPanel @close="handleCloseEventsPanel" />
        </div>
      </Transition>
    </div>

    <!-- Empty State -->
    <div v-else class="flex-1 flex items-center justify-center theme-text-muted">
      <p>Select a project to start coding</p>
    </div>

    <!-- AI Assistant Floating Button -->
    <button
      v-if="(activeTab || isFileEditMode) && !showAIAssistant"
      class="fixed bottom-6 right-6 w-12 h-12 rounded-full bg-blue-500 hover:bg-blue-400 text-white shadow-lg flex items-center justify-center transition-all hover:scale-105 z-40"
      title="AI Assistant"
      @click="showAIAssistant = true"
    >
      <Bot class="w-5 h-5" />
    </button>

    <!-- History Modal -->
    <HistoryModal />
    <DebuggerInstallModal />

    <!-- Info Modal -->
    <InfoModal :show="showInfo" @close="showInfo = false" />
  </div>
</template>

<style scoped>
/* Loading overlay fade transition */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active {
  transition:
    transform 0.4s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, opacity;
}

.slide-leave-active {
  transition:
    transform 0.2s ease-out,
    opacity 0.2s ease-out;
}

.slide-enter-from {
  transform: translateX(40%);
  opacity: 0;
}

.slide-leave-to {
  transform: translateX(100%);
  opacity: 0;
}

.slide-right-enter-active {
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.slide-right-leave-active {
  transition: transform 0.2s ease-out;
}

.slide-right-enter-from,
.slide-right-leave-to {
  transform: translateX(100%);
}
</style>

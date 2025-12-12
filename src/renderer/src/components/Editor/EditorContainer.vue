<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useTabStore } from '../../stores/tabStore'
import { useTinker } from '../../composables/useTinker'
import TabBar from '../Tabs/TabBar.vue'
import CodeEditor from './CodeEditor.vue'
import OutputContainer from './OutputContainer.vue'
import SQLPanel from './SQLPanel.vue'
import RayPanel from './RayPanel.vue'
import PailPanel from './PailPanel.vue'
import HistoryModal from './HistoryModal.vue'
import RayInstallModal from './RayInstallModal.vue'
import { Play, Trash2, Zap, LayoutGrid, History } from 'lucide-vue-next'
import { useRayStore } from '../../stores/rayStore'
import { useRay } from '../../composables/useRay'
import { usePailStore } from '../../stores/pailStore'
import { usePail } from '../../composables/usePail'
import { useHttpStore } from '../../stores/httpStore'
import { usePanelModeStore } from '../../stores/panelModeStore'
import { useHistoryStore } from '../../stores/historyStore'

const projectStore = useProjectStore()
const tabStore = useTabStore()
const rayStore = useRayStore()
const pailStore = usePailStore()
const httpStore = useHttpStore()
const panelModeStore = usePanelModeStore()
const historyStore = useHistoryStore()
const { toggleServer } = useRay()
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

async function checkRayInstallation() {
  if (projectPath.value) {
    const hasRay = await window.electronAPI.checkRayInstalled(projectPath.value)
    rayStore.setInstalled(hasRay)
    // Auto-enable Ray listening if package is installed
    rayStore.setListening(hasRay)
  }
}

// Reload environment and check Ray when project changes
watch(projectPath, () => {
  loadProjectEnv()
  checkRayInstallation()
}, { immediate: true })

const isProduction = computed(() => projectEnv.value === 'production')
const envLabel = computed(() => projectEnv.value.toUpperCase())

// Resizable split pane - all values in percentages
// Default: Code 40%, Output 30%, SQL 15%, Ray 15%
const codeWidth = ref(40) // percentage
const sqlPanelWidth = ref(15) // percentage
const rayPanelWidth = ref(15) // percentage
const pailPanelWidth = ref(15) // percentage
const isResizing = ref(false)
const isResizingSql = ref(false)
const isResizingRay = ref(false)
const isResizingPail = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

const MIN_PANEL_WIDTH = 10 // minimum percentage

// Computed panel visibility (respects Static/Dynamic mode)
// Dynamic: only show panels when they have data
// Static: always show all panels
const showSql = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, only show if there are SQL queries
  return (activeTab.value?.sqlQueries?.length ?? 0) > 0
})

const showRay = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, only show if there are Ray events
  return rayStore.eventCount > 0
})

const showPail = computed(() => {
  if (panelModeStore.isStatic) return true
  // In dynamic mode, only show if there are Pail logs
  return pailStore.logCount > 0
})

// Check if there's any data to clear
const hasDataToClear = computed(() => {
  return !!(
    activeTab.value?.output ||
    (activeTab.value?.sqlQueries?.length ?? 0) > 0 ||
    rayStore.eventCount > 0 ||
    pailStore.logCount > 0 ||
    httpStore.requestCount > 0
  )
})

// Compute output width (remaining space after other panels)
const outputWidth = computed(() => {
  const sqlWidth = showSql.value ? sqlPanelWidth.value : 0
  const rayWidth = showRay.value ? rayPanelWidth.value : 0
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  return 100 - codeWidth.value - sqlWidth - rayWidth - pailWidth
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
    (showRay.value ? rayPanelWidth.value : 0) -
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
  // Calculate percentage from right edge (accounting for Ray and Pail panels)
  const rayWidth = showRay.value ? rayPanelWidth.value : 0
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - rayWidth - pailWidth
  // Ensure SQL panel stays within bounds
  const maxSqlWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - rayWidth - pailWidth
  sqlPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxSqlWidth, newWidth))
}

function stopResizeSql() {
  isResizingSql.value = false
  document.removeEventListener('mousemove', onResizeSql)
  document.removeEventListener('mouseup', stopResizeSql)
}

function startResizeRay(e: MouseEvent) {
  isResizingRay.value = true
  document.addEventListener('mousemove', onResizeRay)
  document.addEventListener('mouseup', stopResizeRay)
  e.preventDefault()
}

function onResizeRay(e: MouseEvent) {
  if (!isResizingRay.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  // Calculate percentage from right edge (accounting for Pail panel)
  const pailWidth = showPail.value ? pailPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - pailWidth
  // Ensure Ray panel stays within bounds
  const sqlWidth = showSql.value ? sqlPanelWidth.value : 0
  const maxRayWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - sqlWidth - pailWidth
  rayPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxRayWidth, newWidth))
}

function stopResizeRay() {
  isResizingRay.value = false
  document.removeEventListener('mousemove', onResizeRay)
  document.removeEventListener('mouseup', stopResizeRay)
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
  const rayWidth = showRay.value ? rayPanelWidth.value : 0
  const maxPailWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - sqlWidth - rayWidth
  pailPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxPailWidth, posFromRight))
}

function stopResizePail() {
  isResizingPail.value = false
  document.removeEventListener('mousemove', onResizePail)
  document.removeEventListener('mouseup', stopResizePail)
}

// Get tabs for current project
const projectTabs = computed(() => {
  if (!projectStore.activeProject) return []
  return tabStore.tabsForProject(projectStore.activeProject.id)
})

const activeTab = computed(() => tabStore.activeTab)

// Create initial tab when project is selected and load saved code
watch(
  () => projectStore.activeProject,
  async (project) => {
    if (project) {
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

function handleNewTab() {
  if (projectStore.activeProject) {
    tabStore.createTab(projectStore.activeProject.id)
  }
}

function handleCloseTab(tabId: string) {
  tabStore.closeTab(tabId)

  // Create new tab if all closed
  if (projectStore.activeProject && projectTabs.value.length === 0) {
    tabStore.createTab(projectStore.activeProject.id)
  }
}

function handleSelectTab(tabId: string) {
  tabStore.setActiveTab(tabId)
}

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
  rayStore.clearEvents()
  pailStore.clearLogs()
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
}

async function handleToggleRay() {
  // If trying to enable Ray and it's not installed, show modal
  if (!rayStore.isListening && !rayStore.isInstalled) {
    rayStore.openInstallModal()
    return
  }
  await toggleServer()
}

function handleCloseRayPanel() {
  rayStore.setPanelVisible(false)
}

async function handleTogglePail() {
  await togglePail()
}

function handleClosePailPanel() {
  pailStore.setPanelVisible(false)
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
  <div class="flex flex-col h-full overflow-hidden bg-zinc-950">
    <!-- Tab Bar (hidden) -->
    <!-- <TabBar
      :tabs="projectTabs"
      :active-tab-id="tabStore.activeTabId"
      @select="handleSelectTab"
      @close="handleCloseTab"
      @new="handleNewTab"
    /> -->

    <!-- Toolbar -->
    <div class="flex items-center justify-between px-3 py-2 bg-zinc-950 border-b border-zinc-800">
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
      <div class="flex items-center rounded-md border border-black overflow-hidden">
        <button
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold transition-colors"
          :class="panelModeStore.isDynamic
            ? 'bg-amber-400/20 text-amber-400'
            : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'"
          @click="panelModeStore.setMode('dynamic')"
          title="Dynamic: Panels open when data arrives"
        >
          <Zap class="w-3.5 h-3.5" />
          Dynamic
        </button>
        <div class="w-px h-5 bg-black"></div>
        <button
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-bold transition-colors"
          :class="panelModeStore.isStatic
            ? 'bg-amber-400/20 text-amber-400'
            : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800'"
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
          <Play class="w-3.5 h-3.5" />
          Run
        </button>
      </div>
    </div>

    <!-- Split Pane Editor -->
    <div
      v-if="activeTab"
      ref="containerRef"
      class="flex-1 flex overflow-hidden"
      :class="{ 'select-none': isResizing || isResizingSql || isResizingRay || isResizingPail }"
    >
      <!-- Code Editor Pane -->
      <div
        class="h-full overflow-hidden flex-shrink-0"
        :style="{ width: `${codeWidth}%` }"
      >
        <div class="h-full flex flex-col min-h-0 bg-zinc-900">
          <div class="flex items-center justify-between px-3 py-1.5 bg-black border-b border-zinc-800 flex-shrink-0">
            <!-- Left: Code label -->
            <span class="text-xs font-medium text-zinc-500 uppercase tracking-wider">Code</span>

            <!-- Center: Listening toggles -->
            <div class="flex items-center gap-3">
              <span class="text-xs font-medium text-zinc-500">Listening:</span>

              <!-- SQL Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="activeTab?.showSqlPanel ? 'bg-amber-500' : 'bg-zinc-700 group-hover:bg-zinc-600'"
                  @click="handleToggleSql"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="activeTab?.showSqlPanel ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="activeTab?.showSqlPanel ? 'text-amber-400' : 'text-zinc-500'">
                  SQL
                  <span v-if="(activeTab?.sqlQueries?.length ?? 0) > 0" class="text-[10px] text-zinc-400">({{ activeTab?.sqlQueries?.length }})</span>
                </span>
              </label>

              <!-- Ray Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="rayStore.isListening ? 'bg-amber-500' : 'bg-zinc-700 group-hover:bg-zinc-600'"
                  @click="handleToggleRay"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="rayStore.isListening ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="rayStore.isListening ? 'text-amber-400' : 'text-zinc-500'">
                  Ray
                  <span v-if="rayStore.eventCount > 0" class="text-[10px] text-zinc-400">({{ rayStore.eventCount }})</span>
                </span>
              </label>

              <!-- Pail/Logs Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="pailStore.isEnabled ? 'bg-amber-500' : 'bg-zinc-700 group-hover:bg-zinc-600'"
                  @click="handleTogglePail"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="pailStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="pailStore.isEnabled ? 'text-amber-400' : 'text-zinc-500'">
                  Logs
                  <span v-if="pailStore.logCount > 0" class="text-[10px] text-zinc-400">({{ pailStore.logCount }})</span>
                </span>
              </label>

              <!-- HTTP Switch -->
              <label class="flex items-center gap-1.5 cursor-pointer group">
                <div
                  class="relative w-7 h-4 rounded-full transition-colors"
                  :class="httpStore.isEnabled ? 'bg-amber-500' : 'bg-zinc-700 group-hover:bg-zinc-600'"
                  @click="handleToggleHttp"
                >
                  <div
                    class="absolute top-0.5 w-3 h-3 rounded-full bg-white transition-transform"
                    :class="httpStore.isEnabled ? 'translate-x-3.5' : 'translate-x-0.5'"
                  ></div>
                </div>
                <span class="text-xs font-medium" :class="httpStore.isEnabled ? 'text-amber-400' : 'text-zinc-500'">
                  HTTP
                  <span v-if="httpStore.requestCount > 0" class="text-[10px] text-zinc-400">({{ httpStore.requestCount }})</span>
                </span>
              </label>
            </div>

            <!-- Right: History button -->
            <button
              class="w-6 h-6 flex items-center justify-center rounded transition-colors relative"
              :class="historyStore.isModalOpen
                ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'"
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
        class="w-1 bg-zinc-800 hover:bg-amber-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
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
          :is-executing="activeTab.isExecuting"
        />
      </div>

      <!-- SQL Panel (slides in from right) -->
      <Transition name="slide">
        <template v-if="showSql">
          <!-- SQL Panel Resize Handle -->
          <div
            class="w-1 bg-zinc-800 hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeSql"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition name="slide">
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

      <!-- Ray Panel (slides in from right) -->
      <Transition name="slide">
        <template v-if="showRay">
          <!-- Ray Panel Resize Handle -->
          <div
            class="w-1 bg-zinc-800 hover:bg-emerald-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeRay"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-emerald-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition name="slide">
        <div
          v-if="showRay"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${rayPanelWidth}%` }"
        >
          <RayPanel @close="handleCloseRayPanel" />
        </div>
      </Transition>

      <!-- Pail Panel (slides in from right) -->
      <Transition name="slide">
        <template v-if="showPail">
          <!-- Pail Panel Resize Handle -->
          <div
            class="w-1 bg-zinc-800 hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizePail"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>
      </Transition>
      <Transition name="slide">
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
    <div v-else class="flex-1 flex items-center justify-center text-zinc-500">
      <p>Select a project to start coding</p>
    </div>

    <!-- History Modal -->
    <HistoryModal />
    <RayInstallModal />
  </div>
</template>

<style scoped>
.slide-enter-active,
.slide-leave-active {
  transition: all 0.2s ease-out;
}

.slide-enter-from,
.slide-leave-to {
  transform: translateX(100%);
  opacity: 0;
}
</style>

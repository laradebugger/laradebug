<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useTabStore } from '../../stores/tabStore'
import { useTinker } from '../../composables/useTinker'
import TabBar from '../Tabs/TabBar.vue'
import CodeEditor from './CodeEditor.vue'
import OutputPanel from './OutputPanel.vue'
import SQLPanel from './SQLPanel.vue'
import { Play, Trash2, Code } from 'lucide-vue-next'

const projectStore = useProjectStore()
const tabStore = useTabStore()

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, clearOutput } = useTinker(() => projectPath.value)

// Resizable split pane (code/output)
const splitPosition = ref(50) // percentage
const isResizing = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

// Resizable SQL panel
const sqlPanelWidth = ref(320) // pixels
const isResizingSql = ref(false)
const MIN_SQL_WIDTH = 200
const MAX_SQL_WIDTH = 600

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
  splitPosition.value = Math.max(20, Math.min(80, newPosition))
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
  const newWidth = rect.right - e.clientX
  sqlPanelWidth.value = Math.max(MIN_SQL_WIDTH, Math.min(MAX_SQL_WIDTH, newWidth))
}

function stopResizeSql() {
  isResizingSql.value = false
  document.removeEventListener('mousemove', onResizeSql)
  document.removeEventListener('mouseup', stopResizeSql)
}

// Get tabs for current project
const projectTabs = computed(() => {
  if (!projectStore.activeProject) return []
  return tabStore.tabsForProject(projectStore.activeProject.id)
})

const activeTab = computed(() => tabStore.activeTab)

// Create initial tab when project is selected
watch(
  () => projectStore.activeProject,
  (project) => {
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
    }
  },
  { immediate: true }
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
    <!-- Tab Bar -->
    <TabBar
      :tabs="projectTabs"
      :active-tab-id="tabStore.activeTabId"
      @select="handleSelectTab"
      @close="handleCloseTab"
      @new="handleNewTab"
    />

    <!-- Toolbar -->
    <div class="flex items-center justify-between px-3 py-2 bg-zinc-950 border-b border-zinc-800">
      <div class="flex-1 min-w-0">
        <span class="text-xs text-zinc-500 font-mono truncate block">{{ projectPath }}</span>
      </div>
      <div class="flex gap-2 flex-shrink-0">
        <button
          class="btn btn-ghost text-sm"
          @click="handleClear"
          :disabled="!activeTab?.output"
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
      :class="{ 'select-none': isResizing || isResizingSql }"
    >
      <!-- Code Editor Pane -->
      <div
        class="h-full overflow-hidden"
        :style="{ width: `${splitPosition}%` }"
      >
        <div class="h-full flex flex-col min-h-0 bg-zinc-900">
          <div class="flex items-center justify-between px-3 py-1.5 bg-black border-b border-zinc-800 flex-shrink-0">
            <span class="text-xs font-medium text-zinc-500 uppercase tracking-wider">Code</span>
            <div class="w-6 h-6 flex items-center justify-center">
              <Code class="w-3.5 h-3.5 text-zinc-500" />
            </div>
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

      <!-- Output Pane -->
      <div
        class="h-full overflow-hidden flex-1"
        :style="{ width: activeTab.showSqlPanel ? `calc(${100 - splitPosition}% - ${sqlPanelWidth}px)` : `${100 - splitPosition}%` }"
      >
        <OutputPanel
          :output="activeTab.output"
          :output-format="activeTab.outputFormat"
          :is-executing="activeTab.isExecuting"
          :sql-query-count="activeTab.sqlQueries.length"
          :show-sql-panel="activeTab.showSqlPanel"
          @toggle-sql="handleToggleSql"
        />
      </div>

      <!-- SQL Panel (slides in from right) -->
      <Transition name="slide">
        <template v-if="activeTab.showSqlPanel">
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
          v-if="activeTab.showSqlPanel"
          class="h-full overflow-hidden flex-shrink-0"
          :style="{ width: `${sqlPanelWidth}px` }"
        >
          <SQLPanel
            :queries="activeTab.sqlQueries"
            @close="handleCloseSqlPanel"
          />
        </div>
      </Transition>
    </div>

    <!-- Empty State -->
    <div v-else class="flex-1 flex items-center justify-center text-zinc-500">
      <p>Select a project to start coding</p>
    </div>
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

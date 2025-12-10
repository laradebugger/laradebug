<script setup lang="ts">
import { computed, watch, onMounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useTabStore } from '../../stores/tabStore'
import { useTinker } from '../../composables/useTinker'
import TabBar from '../Tabs/TabBar.vue'
import CodeEditor from './CodeEditor.vue'
import OutputPanel from './OutputPanel.vue'

const projectStore = useProjectStore()
const tabStore = useTabStore()

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, clearOutput } = useTinker(() => projectPath.value)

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

function insertCode(code: string) {
  if (activeTab.value) {
    const currentCode = activeTab.value.code
    const newCode = currentCode ? currentCode + '\n' + code : code
    tabStore.updateTabCode(activeTab.value.id, newCode)
  }
}

// Expose insertCode method to parent
defineExpose({
  insertCode
})
</script>

<template>
  <div class="editor-container">
    <TabBar
      :tabs="projectTabs"
      :active-tab-id="tabStore.activeTabId"
      @select="handleSelectTab"
      @close="handleCloseTab"
      @new="handleNewTab"
    />

    <div class="editor-toolbar">
      <div class="toolbar-left">
        <span class="project-path truncate">{{ projectPath }}</span>
      </div>
      <div class="toolbar-right">
        <button
          class="btn btn-ghost"
          @click="handleClear"
          :disabled="!activeTab?.output"
        >
          Clear
        </button>
        <button
          class="btn btn-primary"
          @click="handleExecute"
          :disabled="!activeTab?.code.trim() || activeTab?.isExecuting"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 3.5a.5.5 0 0 1 .764-.425l8.514 5.147a.5.5 0 0 1 0 .854l-8.514 5.147A.5.5 0 0 1 4 13.5v-10z"/>
          </svg>
          Run
        </button>
      </div>
    </div>

    <div v-if="activeTab" class="editor-main">
      <CodeEditor
        :model-value="activeTab.code"
        @update:model-value="handleCodeChange"
        @execute="handleExecute"
      />
      <OutputPanel
        :output="activeTab.output"
        :is-executing="activeTab.isExecuting"
      />
    </div>
  </div>
</template>

<style scoped>
.editor-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.editor-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
}

.toolbar-left {
  flex: 1;
  min-width: 0;
}

.project-path {
  font-size: 12px;
  color: var(--text-muted);
  font-family: var(--font-mono);
}

.toolbar-right {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.editor-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
</style>

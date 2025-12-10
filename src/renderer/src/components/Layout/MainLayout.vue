<script setup lang="ts">
import { ref, computed } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import ProjectList from '../Sidebar/ProjectList.vue'
import SnippetsList from '../Sidebar/SnippetsList.vue'
import EditorContainer from '../Editor/EditorContainer.vue'

const projectStore = useProjectStore()

const hasActiveProject = computed(() => !!projectStore.activeProject)

type SidebarTab = 'projects' | 'snippets'
const activeTab = ref<SidebarTab>('projects')

const editorContainerRef = ref<InstanceType<typeof EditorContainer> | null>(null)

function handleSnippetInsert(code: string): void {
  editorContainerRef.value?.insertCode(code)
}
</script>

<template>
  <div class="layout">
    <!-- Title bar drag region -->
    <div class="title-bar drag-region">
      <div class="title-bar-content no-drag">
        <span class="app-title">Laravel Tinker</span>
        <span v-if="projectStore.activeProject" class="project-name">
          - {{ projectStore.activeProject.name }}
        </span>
      </div>
    </div>

    <div class="main-container">
      <!-- Sidebar -->
      <aside class="sidebar no-drag">
        <div class="sidebar-tabs">
          <button
            class="sidebar-tab"
            :class="{ active: activeTab === 'projects' }"
            @click="activeTab = 'projects'"
          >
            Projects
          </button>
          <button
            class="sidebar-tab"
            :class="{ active: activeTab === 'snippets' }"
            @click="activeTab = 'snippets'"
          >
            Snippets
          </button>
        </div>
        <div class="sidebar-content">
          <ProjectList v-if="activeTab === 'projects'" />
          <SnippetsList v-else @insert="handleSnippetInsert" />
        </div>
      </aside>

      <!-- Main content area -->
      <main class="content no-drag">
        <div v-if="!hasActiveProject" class="welcome">
          <div class="welcome-content">
            <h1>Welcome to Laravel Tinker</h1>
            <p>Select a Laravel project from the sidebar or add a new one to get started.</p>
            <button class="btn btn-primary" @click="projectStore.selectProject()">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M14 7H9V2H7v5H2v2h5v5h2V9h5z"/>
              </svg>
              Add Laravel Project
            </button>
          </div>
        </div>

        <EditorContainer v-else ref="editorContainerRef" />
      </main>
    </div>
  </div>
</template>

<style scoped>
.layout {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
}

.title-bar {
  height: var(--header-height);
  background: #09090b; /* zinc-950 */
  border-bottom: 1px solid #27272a; /* zinc-800 */
  display: flex;
  align-items: center;
  padding-left: 80px; /* Space for macOS traffic lights */
}

.title-bar-content {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
}

.app-title {
  font-weight: 600;
  color: var(--text-primary);
}

.project-name {
  color: var(--text-secondary);
}

.main-container {
  display: flex;
  flex: 1;
  overflow: hidden;
}

.sidebar {
  width: var(--sidebar-width);
  background: var(--bg-secondary);
  border-right: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.sidebar-tabs {
  display: flex;
  border-bottom: 1px solid var(--border-color);
}

.sidebar-tab {
  flex: 1;
  padding: 10px 12px;
  background: transparent;
  border: none;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s;
}

.sidebar-tab:hover {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.sidebar-tab.active {
  color: var(--accent-color);
  border-bottom: 2px solid var(--accent-color);
}

.sidebar-content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.welcome {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 40px;
}

.welcome-content {
  text-align: center;
  max-width: 400px;
}

.welcome-content h1 {
  font-size: 24px;
  font-weight: 600;
  margin-bottom: 12px;
  color: var(--text-primary);
}

.welcome-content p {
  color: var(--text-secondary);
  margin-bottom: 24px;
  line-height: 1.5;
}
</style>

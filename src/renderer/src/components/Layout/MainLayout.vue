<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import ProjectList from '../Sidebar/ProjectList.vue'
import SnippetsList from '../Sidebar/SnippetsList.vue'
import EditorContainer from '../Editor/EditorContainer.vue'
import SettingsModal from '../Settings/SettingsModal.vue'
import { PanelLeftClose, PanelLeft, FolderCode, CodeXml } from 'lucide-vue-next'

const projectStore = useProjectStore()
const settingsStore = useSettingsStore()

const hasActiveProject = computed(() => !!projectStore.activeProject)

type SidebarTab = 'projects' | 'snippets'
const activeTab = ref<SidebarTab>('projects')
const sidebarCollapsed = ref(false)

const editorContainerRef = ref<InstanceType<typeof EditorContainer> | null>(null)

function handleSnippetInsert(code: string): void {
  editorContainerRef.value?.insertCode(code)
}

function toggleSidebar(): void {
  sidebarCollapsed.value = !sidebarCollapsed.value
}

// Menu event listener for settings
let cleanupSettingsListener: (() => void) | null = null

onMounted(async () => {
  // Load settings on mount
  await settingsStore.loadSettings()

  // Listen for menu:showSettings event
  cleanupSettingsListener = window.electronAPI.onMenuShowSettings(() => {
    settingsStore.openModal()
  })
})

onUnmounted(() => {
  cleanupSettingsListener?.()
})
</script>

<template>
  <div class="flex flex-col h-screen overflow-hidden">
    <!-- Title bar drag region -->
    <div class="h-9 bg-zinc-950 border-b border-zinc-800 flex items-center pl-20 drag-region">
      <div class="flex items-center gap-1 text-[13px] no-drag">
        <span class="font-semibold text-zinc-100">Laradebug</span>
        <span v-if="projectStore.activeProject" class="text-zinc-500">
          - {{ projectStore.activeProject.name }}
        </span>
      </div>
    </div>

    <div class="flex flex-1 overflow-hidden">
      <!-- Sidebar -->
      <aside
        class="bg-zinc-900 border-r border-zinc-800 flex flex-col overflow-hidden transition-all duration-200 no-drag"
        :class="sidebarCollapsed ? 'w-11' : 'w-60'"
      >
        <div class="flex border-b border-zinc-800">
          <div v-if="!sidebarCollapsed" class="flex flex-1">
            <button
              class="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium cursor-pointer transition-all duration-150 relative"
              :class="activeTab === 'projects'
                ? 'text-amber-400 bg-zinc-950'
                : 'text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800/30'"
              @click="activeTab = 'projects'"
            >
              <FolderCode class="w-3.5 h-3.5" />
              Projects
              <span
                v-if="activeTab === 'projects'"
                class="absolute bottom-0 left-2 right-2 h-0.5 bg-amber-400 rounded-full"
              />
            </button>
            <button
              class="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium cursor-pointer transition-all duration-150 relative"
              :class="activeTab === 'snippets'
                ? 'text-amber-400 bg-zinc-950'
                : 'text-zinc-500 hover:text-zinc-100 hover:bg-zinc-800/30'"
              @click="activeTab = 'snippets'"
            >
              <CodeXml class="w-3.5 h-3.5" />
              Snippets
              <span
                v-if="activeTab === 'snippets'"
                class="absolute bottom-0 left-2 right-2 h-0.5 bg-amber-400 rounded-full"
              />
            </button>
          </div>
          <button
            class="flex items-center justify-center w-11 bg-transparent border-none text-zinc-500 cursor-pointer transition-all duration-150 hover:text-zinc-100 hover:bg-zinc-800 flex-shrink-0"
            :class="sidebarCollapsed ? 'w-full py-2.5' : ''"
            @click="toggleSidebar"
            :title="sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'"
          >
            <PanelLeft v-if="sidebarCollapsed" class="w-4 h-4" />
            <PanelLeftClose v-else class="w-4 h-4" />
          </button>
        </div>
        <div v-if="!sidebarCollapsed" class="flex-1 overflow-hidden flex flex-col">
          <ProjectList v-if="activeTab === 'projects'" />
          <SnippetsList v-else @insert="handleSnippetInsert" />
        </div>
      </aside>

      <!-- Main content area -->
      <main class="flex-1 flex flex-col overflow-hidden no-drag">
        <div v-if="!hasActiveProject" class="flex-1 flex items-center justify-center p-10">
          <div class="text-center max-w-md">
            <h1 class="text-2xl font-semibold mb-3 text-zinc-100">Welcome to Laradebug</h1>
            <p class="text-zinc-500 mb-6 leading-relaxed">Select a Laravel project from the sidebar or add a new one to get started.</p>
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

    <!-- Settings Modal -->
    <SettingsModal />
  </div>
</template>

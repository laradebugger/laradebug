<script setup lang="ts">
import { ref, computed, nextTick, onMounted, onUnmounted, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useServiceStatusStore } from '../../stores/serviceStatusStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useUIStore } from '../../stores/uiStore'
import { useHistoryStore } from '../../stores/historyStore'
import { useConfirm } from '../../composables/useConfirm'
import { useTheme } from '../../composables/useTheme'
import type { SshSettings } from '../../../../shared/types'
import ProjectList from '../Sidebar/ProjectList.vue'
import SnippetsList from '../Sidebar/SnippetsList.vue'
import FileBrowser from '../Sidebar/FileBrowser.vue'
import EditorContainer from '../Editor/EditorContainer.vue'
import SettingsModal from '../Settings/SettingsModal.vue'
import CommandPalette from '../UI/CommandPalette.vue'
import { usePalette } from '../../composables/usePalette'
import { registerPaletteProviders } from '../../palette'
import type { Snippet } from '../../types'
import AboutModal from '../UI/AboutModal.vue'
import PortConflictModal from '../UI/PortConflictModal.vue'
import ServiceStatusIndicators from './ServiceStatusIndicators.vue'
import OnboardingModal from '../Onboarding/OnboardingModal.vue'
import ConfirmModal from '../UI/ConfirmModal.vue'
import NoticeLine from '../UI/NoticeLine.vue'
import { useFileStore } from '../../stores/fileStore'
import { PanelLeftClose, FolderCode, CodeXml } from 'lucide-vue-next'

const projectStore = useProjectStore()
const settingsStore = useSettingsStore()
const serviceStatusStore = useServiceStatusStore()
const sessionStore = useSessionStore()
const historyStore = useHistoryStore()
const confirm = useConfirm()
const fileStore = useFileStore()
const uiStore = useUIStore()
const { sidebarCollapsed } = storeToRefs(uiStore)
const { toggleSidebar } = uiStore
const { watchTheme } = useTheme()

const hasActiveProject = computed(() => !!projectStore.activeProject)

// Tell main how many tabs have unsaved edits so closing the window can ask first
watch(
  () => fileStore.unsavedCount,
  (count) => {
    window.electronAPI.setUnsavedCount(count)
  },
  { immediate: true }
)

// Main cannot draw the dialog itself, so it asks here before closing or quitting
let cleanupConfirmCloseListener: (() => void) | null = null
async function handleConfirmClose(request: { reason: 'close' | 'quit' }): Promise<void> {
  const action = request.reason === 'quit' ? 'quit' : 'close the window'
  const discard = await fileStore.confirmDiscardChanges(action)
  await window.electronAPI.answerCloseConfirmation(discard)
}
const activeProjectPath = computed(() => projectStore.activeProject?.path || null)

// Get SSH settings for the current execution target
function getActiveSshSettings(): SshSettings | undefined {
  const project = projectStore.activeProject
  if (!project) return undefined
  const session = sessionStore.getSession(project.id)
  if (!session || session.executionTarget === 'local') return undefined
  const sshConfig = project.sshConfigs?.find((c) => c.id === session.executionTarget)
  if (!sshConfig) return undefined
  // Strip the 'id' field to get SshSettings
  const { id: _, ...sshSettings } = sshConfig
  return sshSettings
}

// Track execution target changes
const activeExecutionTarget = computed(() => {
  const project = projectStore.activeProject
  if (!project) return 'local'
  return sessionStore.getSession(project.id)?.executionTarget || 'local'
})

// Watch for project changes AND execution target changes
watch(
  [activeProjectPath, activeExecutionTarget],
  async ([newPath]) => {
    if (newPath) {
      await serviceStatusStore.checkStatuses(newPath, getActiveSshSettings())
    } else {
      serviceStatusStore.resetStatuses()
    }
  },
  { immediate: true }
)

// Refresh handler for manual refresh
async function refreshServiceStatus() {
  if (activeProjectPath.value) {
    await serviceStatusStore.checkStatuses(activeProjectPath.value, getActiveSshSettings())
  }
}

type SidebarTab = 'projects' | 'snippets'
const activeTab = ref<SidebarTab>('projects')

const editorContainerRef = ref<InstanceType<typeof EditorContainer> | null>(null)

function handleSnippetInsert(code: string): void {
  editorContainerRef.value?.insertCode(code)
}

// Handle going back from file browser to project list
function handleFileBrowserBack(): void {
  fileStore.reset()
  projectStore.clearActiveProject()
}

// One palette for files (⌘⇧F), snippets (⌘⇧S), projects (⌘P), history and captures
const palette = usePalette()
const snippetsListRef = ref<InstanceType<typeof SnippetsList> | null>(null)
let cleanupProviders: (() => void) | null = null

// Onboarding modal
const showOnboarding = ref(false)

// About modal
const showAbout = ref(false)

// Port conflict modal
const showPortConflict = ref(false)
const conflictPort = ref(23517)

// Fullscreen detection
const isFullscreen = ref(false)
let cleanupFullscreenListener: (() => void) | null = null

// Keyboard shortcut handler (⌘⇧F, ⌘⇧S and ⌘P arrive through the menu)
function handleKeydown(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey
  if (mod && e.key === 'f' && !e.shiftKey) {
    // Fallback: Cmd+F opens the file search when Monaco isn't focused
    // (when Monaco has focus, it intercepts Cmd+F for its native Find widget)
    if (hasActiveProject.value) {
      e.preventDefault()
      palette.open({ group: 'files' })
    }
  } else if (mod && e.key === 'b' && !e.shiftKey) {
    e.preventDefault()
    toggleSidebar()
  }
}

// Menu event listeners
let cleanupSettingsListener: (() => void) | null = null
let cleanupSnippetSearchListener: (() => void) | null = null
let cleanupSearchFilesListener: (() => void) | null = null
let cleanupSwitchProjectListener: (() => void) | null = null
let cleanupAboutListener: (() => void) | null = null
let cleanupPortConflictListener: (() => void) | null = null
let cleanupOpenProjectListener: (() => void) | null = null

onMounted(async () => {
  // Load settings on mount
  await settingsStore.loadSettings()

  // Initialize theme watching (applies current theme and watches for changes)
  watchTheme()

  // Show onboarding if not completed
  if (!settingsStore.settings.onboardingComplete) {
    showOnboarding.value = true
  }

  cleanupConfirmCloseListener = window.electronAPI.onConfirmClose(handleConfirmClose)

  // Listen for menu:showSettings event
  cleanupSettingsListener = window.electronAPI.onMenuShowSettings(() => {
    settingsStore.openModal()
  })

  // The palette's shortcuts come through the menu
  cleanupSnippetSearchListener = window.electronAPI.onMenuSearchSnippets(() => {
    palette.open({ group: 'snippets' })
  })
  cleanupSearchFilesListener = window.electronAPI.onMenuSearchFiles(() => {
    if (hasActiveProject.value) palette.open({ group: 'files' })
  })
  cleanupSwitchProjectListener = window.electronAPI.onMenuSwitchProject(() => {
    palette.open({ group: 'projects' })
  })
  cleanupProviders = registerPaletteProviders({
    insertCode: (code: string) => editorContainerRef.value?.insertCode(code),
    openSnippetForEdit: async (snippet: Snippet) => {
      // The list (and its edit dialog) only exists while the Snippets tab shows
      activeTab.value = 'snippets'
      await nextTick()
      snippetsListRef.value?.openEditSnippetModal(snippet)
    },
    loadHistory: (code: string) => {
      if (projectStore.activeProject) sessionStore.updateCode(projectStore.activeProject.id, code)
    },
    clearHistory: async () => {
      const project = projectStore.activeProject
      if (!project) return
      const ok = await confirm.ask({
        title: 'Clear run history?',
        message: `Every saved run for ${project.name} is deleted. This cannot be undone.`,
        confirmLabel: 'Clear',
        destructive: true
      })
      if (ok) await historyStore.clearHistory(project.id)
    }
  })

  // Listen for menu:showAbout event
  cleanupAboutListener = window.electronAPI.onMenuShowAbout(() => {
    showAbout.value = true
  })

  // Listen for debugger port conflict event
  cleanupPortConflictListener = window.electronAPI.onDebuggerPortConflict(({ port }) => {
    conflictPort.value = port
    showPortConflict.value = true
  })

  // Listen for menu:openProject event (Cmd+O)
  cleanupOpenProjectListener = window.electronAPI.onMenuOpenProject(() => {
    projectStore.selectProject()
  })

  // Register keyboard shortcut
  window.addEventListener('keydown', handleKeydown)

  // Listen for fullscreen changes via Electron API
  cleanupFullscreenListener = window.electronAPI.onFullscreenChange((fullscreen) => {
    isFullscreen.value = fullscreen
  })
  // Get initial fullscreen state
  window.electronAPI.isFullscreen().then((fullscreen) => {
    isFullscreen.value = fullscreen
  })
})

onUnmounted(() => {
  cleanupSettingsListener?.()
  cleanupConfirmCloseListener?.()
  cleanupSnippetSearchListener?.()
  cleanupSearchFilesListener?.()
  cleanupSwitchProjectListener?.()
  cleanupProviders?.()
  cleanupAboutListener?.()
  cleanupFullscreenListener?.()
  cleanupPortConflictListener?.()
  cleanupOpenProjectListener?.()
  window.removeEventListener('keydown', handleKeydown)
})

// Port conflict modal handlers
function handlePortConflictOpenSettings(): void {
  showPortConflict.value = false
  settingsStore.openModal()
}

async function handlePortConflictRetry(): Promise<void> {
  showPortConflict.value = false
  try {
    await window.electronAPI.debuggerStart()
  } catch {
    // If it fails again, the port conflict event will re-show the modal
  }
}

async function handlePortConflictDisableAutoStart(): Promise<void> {
  showPortConflict.value = false
  // Update settings to disable auto-start
  await settingsStore.updateSettings({ rayAutoStart: false })
}
</script>

<template>
  <div class="flex flex-col h-screen overflow-hidden theme-bg-primary">
    <!-- Title bar drag region -->
    <div
      class="h-9 theme-bg-primary border-b theme-border flex items-center justify-between pr-3 drag-region"
      :class="isFullscreen ? 'pl-3' : 'pl-20'"
    >
      <div class="flex items-center gap-1 text-[13px] no-drag">
        <span class="font-semibold theme-text-primary">Laradebug</span>
        <span v-if="projectStore.activeProject" class="theme-text-muted">
          - {{ projectStore.activeProject.name }}
        </span>
      </div>

      <!-- Service Status Indicators (far right) -->
      <ServiceStatusIndicators
        :project-path="activeProjectPath"
        @refresh="refreshServiceStatus"
        class="no-drag"
      />
    </div>

    <div class="flex flex-1 overflow-hidden">
      <!-- Sidebar -->
      <aside
        class="theme-bg-secondary border-r theme-border flex flex-col overflow-hidden transition-all duration-200 no-drag"
        :class="sidebarCollapsed ? 'w-0 border-r-0' : 'w-60'"
      >
        <div class="flex border-b theme-border">
          <div class="flex flex-1">
            <button
              class="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium cursor-pointer transition-all duration-150 relative"
              :class="
                activeTab === 'projects'
                  ? 'theme-accent theme-bg-primary'
                  : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
              "
              @click="activeTab = 'projects'"
            >
              <FolderCode class="w-3.5 h-3.5" />
              Projects
              <span
                v-if="activeTab === 'projects'"
                class="absolute bottom-0 left-2 right-2 h-0.5 theme-accent-bg rounded-full"
              />
            </button>
            <button
              class="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-xs font-medium cursor-pointer transition-all duration-150 relative"
              :class="
                activeTab === 'snippets'
                  ? 'theme-accent theme-bg-primary'
                  : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
              "
              @click="activeTab = 'snippets'"
            >
              <CodeXml class="w-3.5 h-3.5" />
              Snippets
              <span
                v-if="activeTab === 'snippets'"
                class="absolute bottom-0 left-2 right-2 h-0.5 theme-accent-bg rounded-full"
              />
            </button>
          </div>
          <button
            class="flex items-center justify-center w-11 bg-transparent border-none theme-text-muted cursor-pointer transition-all duration-150 hover:theme-text-primary hover:theme-bg-hover flex-shrink-0"
            @click="toggleSidebar"
            title="Collapse sidebar (⌘B)"
          >
            <PanelLeftClose class="w-4 h-4" />
          </button>
        </div>
        <div class="flex-1 overflow-hidden flex flex-col">
          <template v-if="activeTab === 'projects'">
            <FileBrowser v-if="hasActiveProject" @back="handleFileBrowserBack" />
            <ProjectList v-else />
          </template>
          <SnippetsList v-else ref="snippetsListRef" @insert="handleSnippetInsert" />
        </div>
      </aside>

      <!-- Main content area -->
      <main class="flex-1 flex flex-col overflow-hidden no-drag">
        <div v-if="!hasActiveProject" class="flex-1 flex items-center justify-center p-10">
          <div class="text-center max-w-md">
            <h1 class="text-2xl font-semibold mb-3 theme-text-primary">Welcome to Laradebug</h1>
            <p class="theme-text-muted mb-6 leading-relaxed">
              Select a Laravel project from the sidebar or add a new one to get started.
            </p>
            <button class="btn btn-primary" @click="projectStore.selectProject()">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
                <path d="M14 7H9V2H7v5H2v2h5v5h2V9h5z" />
              </svg>
              Add Laravel Project
            </button>
          </div>
        </div>

        <EditorContainer
          v-else
          ref="editorContainerRef"
          @open-file-search="palette.open({ group: 'files' })"
        />
      </main>
    </div>

    <!-- Settings Modal -->
    <SettingsModal />
    <ConfirmModal />
    <NoticeLine />

    <CommandPalette />

    <!-- Onboarding Modal -->
    <OnboardingModal :show="showOnboarding" @complete="showOnboarding = false" />

    <!-- About Modal -->
    <AboutModal :show="showAbout" @close="showAbout = false" />

    <!-- Port Conflict Modal -->
    <PortConflictModal
      :show="showPortConflict"
      :port="conflictPort"
      @close="showPortConflict = false"
      @open-settings="handlePortConflictOpenSettings"
      @retry="handlePortConflictRetry"
      @disable-auto-start="handlePortConflictDisableAutoStart"
    />
  </div>
</template>

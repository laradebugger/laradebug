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
import TopBar from './TopBar.vue'
import StatusBar from './StatusBar.vue'
import HistoryTab from '../Sidebar/HistoryTab.vue'
import OnboardingModal from '../Onboarding/OnboardingModal.vue'
import ConfirmModal from '../UI/ConfirmModal.vue'
import NoticeLine from '../UI/NoticeLine.vue'
import { useFileStore } from '../../stores/fileStore'
import { PanelLeftClose, GitBranch } from 'lucide-vue-next'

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
    lastBranchAt = 0
    void refreshBranch()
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

type SidebarTab = 'files' | 'snippets' | 'history'
const activeTab = ref<SidebarTab>('files')
const TABS: { id: SidebarTab; label: string }[] = [
  { id: 'files', label: 'Files' },
  { id: 'snippets', label: 'Snippets' },
  { id: 'history', label: 'History' }
]
const historyToday = computed(() => {
  const today = new Date().toDateString()
  return historyStore.entries.filter((e) => new Date(e.timestamp).toDateString() === today).length
})

// The checked-out branch for the Files header: read on project or target change and on focus, at most once a second
const gitBranch = ref<string | null>(null)
let lastBranchAt = 0
async function refreshBranch(): Promise<void> {
  if (Date.now() - lastBranchAt < 1000) return
  lastBranchAt = Date.now()
  gitBranch.value = activeProjectPath.value
    ? await window.electronAPI.getGitBranch(activeProjectPath.value)
    : null
}

// A past run back into the editor, from the History tab or the palette
function loadHistory(code: string): void {
  if (projectStore.activeProject) sessionStore.updateCode(projectStore.activeProject.id, code)
}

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
let cleanupCommandPaletteListener: (() => void) | null = null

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
    loadHistory,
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
    },
    clearOutput: () => editorContainerRef.value?.clearOutput(),
    clearAllPanels: () => editorContainerRef.value?.clearAllPanels(),
    autoLayout: () => editorContainerRef.value?.autoLayout(),
    showShortcuts: () => editorContainerRef.value?.showShortcuts(),
    openPreferences: () => settingsStore.openModal()
  })

  // ⌘K: the palette with every group
  cleanupCommandPaletteListener = window.electronAPI.onMenuCommandPalette(() => palette.open({}))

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
  window.addEventListener('focus', refreshBranch)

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
  cleanupCommandPaletteListener?.()
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('focus', refreshBranch)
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
    <TopBar
      :fullscreen="isFullscreen"
      @auto-layout="editorContainerRef?.autoLayout()"
      @preferences="settingsStore.openModal()"
      @manage-remotes="editorContainerRef?.openRemoteServers()"
      @refresh-status="refreshServiceStatus"
    />

    <div class="flex flex-1 overflow-hidden">
      <!-- Sidebar -->
      <aside
        class="theme-bg-secondary border-r theme-border flex flex-col overflow-hidden transition-all duration-200 no-drag"
        :class="sidebarCollapsed ? 'w-0 border-r-0' : 'w-60'"
      >
        <div class="flex h-[34px] flex-none border-b theme-border">
          <div class="flex flex-1">
            <button
              v-for="tab in TABS"
              :key="tab.id"
              :data-test="`tab-${tab.id}`"
              class="relative flex flex-1 cursor-pointer items-center justify-center gap-1.5 text-xs font-medium transition-colors"
              :class="
                activeTab === tab.id
                  ? 'theme-accent'
                  : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
              "
              @click="activeTab = tab.id"
            >
              {{ tab.label }}
              <span
                v-if="tab.id === 'history' && historyToday > 0"
                data-test="history-badge"
                class="rounded-full px-1 font-mono text-[9px] theme-bg-tertiary theme-text-secondary"
                >{{ historyToday }}</span
              >
              <span
                v-if="activeTab === tab.id"
                class="absolute bottom-0 left-2 right-2 h-0.5 rounded-full theme-accent-bg"
              />
            </button>
          </div>
          <button
            class="flex w-[34px] flex-shrink-0 cursor-pointer items-center justify-center border-none bg-transparent theme-text-muted transition-all duration-150 hover:theme-bg-hover hover:theme-text-primary"
            @click="toggleSidebar"
            title="Collapse sidebar (⌘B)"
          >
            <PanelLeftClose class="h-4 w-4" />
          </button>
        </div>
        <div class="flex-1 overflow-hidden flex flex-col">
          <template v-if="activeTab === 'files'">
            <div
              v-if="hasActiveProject"
              data-test="files-header"
              class="flex h-[30px] flex-none items-center gap-2 border-b theme-border px-3 text-[10px] font-medium uppercase tracking-[.1em] theme-text-secondary"
            >
              <span class="min-w-0 truncate">{{ projectStore.activeProject?.name }}</span>
              <span
                v-if="gitBranch"
                data-test="git-branch"
                class="flex min-w-0 items-center gap-1 truncate font-mono text-[11px] font-normal normal-case tracking-normal theme-text-muted"
                ><GitBranch class="h-3 w-3 flex-none" />{{ gitBranch }}</span
              >
            </div>
            <FileBrowser v-if="hasActiveProject" @back="handleFileBrowserBack" />
            <ProjectList v-else />
          </template>
          <SnippetsList
            v-else-if="activeTab === 'snippets'"
            ref="snippetsListRef"
            @insert="handleSnippetInsert"
          />
          <HistoryTab v-else @load="loadHistory" />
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

    <StatusBar />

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

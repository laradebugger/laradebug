<script setup lang="ts">
import { watch, computed, ref } from 'vue'
import { ArrowLeft, RefreshCw, GitBranch, Eye, EyeOff, FilePlus, FolderPlus, SlidersHorizontal } from 'lucide-vue-next'

import { useFileStore } from '../../stores/fileStore'
import { notify } from '../../stores/noticeStore'
import { useUIStore } from '../../stores/uiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useFileWatcher } from '../../composables/useFileWatcher'
import FileTreeItem from './FileTreeItem.vue'
import ContextMenu from '../UI/ContextMenu.vue'
import type { ContextMenuItem } from '../UI/ContextMenu.vue'
import FileActionModal from '../UI/FileActionModal.vue'
import type { FileActionType } from '../UI/FileActionModal.vue'
import DockerSettingsModal from '../Settings/DockerSettingsModal.vue'
import NoticeBar from '../UI/NoticeBar.vue'

const emit = defineEmits<{
  back: []
}>()

const fileStore = useFileStore()
const uiStore = useUIStore()
const projectStore = useProjectStore()

// Track refreshing state separately from initial loading
const isRefreshing = ref(false)

// Docker settings modal
const showDockerSettings = ref(false)

// Docker mode label for display
const dockerModeLabel = computed(() => {
  const docker = projectStore.activeProject?.docker
  if (!docker || docker.executionMode === 'local') return null

  switch (docker.executionMode) {
    case 'sail':
      return 'Sail'
    case 'docker-compose':
      return 'Compose'
    case 'docker':
      return 'Docker'
    default:
      return null
  }
})

// Handle Docker settings saved
async function handleDockerSettingsSaved() {
  // Refresh project data to get updated Docker settings
  await projectStore.loadProjects()
}

// Setup file watcher
const projectPath = computed(() => projectStore.activeProject?.path)
const { refreshGitStatus } = useFileWatcher(projectPath)

// Load file tree when project changes
watch(
  () => projectStore.activeProject,
  (project) => {
    if (project) {
      fileStore.loadFileTree(project.path)
    }
  },
  { immediate: true }
)

async function handleBack() {
  if (!(await fileStore.confirmDiscardChanges('leave the project'))) return
  fileStore.reset()
  emit('back')
}

async function refreshTree() {
  if (projectStore.activeProject) {
    isRefreshing.value = true
    const minDelay = new Promise((resolve) => setTimeout(resolve, 350))
    try {
      await Promise.all([
        fileStore.loadFileTree(projectStore.activeProject.path, true),
        refreshGitStatus(),
        minDelay
      ])
    } finally {
      isRefreshing.value = false
    }
  }
}

function handleToggleHidden() {
  fileStore.toggleShowHidden()
}

const visibleRootEntries = computed(() => {
  if (fileStore.showHidden) return fileStore.fileTree
  return fileStore.fileTree.filter((entry) => !entry.name.startsWith('.'))
})

// Root context menu state
const showContextMenu = ref(false)
const contextMenuX = ref(0)
const contextMenuY = ref(0)
const showActionModal = ref(false)
const actionModalType = ref<FileActionType>('newFile')

const contextMenuItems = computed<ContextMenuItem[]>(() => [
  {
    label: 'New File',
    icon: FilePlus,
    action: () => {
      actionModalType.value = 'newFile'
      showActionModal.value = true
    }
  },
  {
    label: 'New Folder',
    icon: FolderPlus,
    action: () => {
      actionModalType.value = 'newFolder'
      showActionModal.value = true
    }
  }
])

function handleRootContextMenu(event: MouseEvent) {
  // Only trigger if clicking on the container itself, not on a file item
  if ((event.target as HTMLElement).closest('.file-tree-item')) return

  event.preventDefault()
  contextMenuX.value = event.clientX
  contextMenuY.value = event.clientY
  showContextMenu.value = true
}

async function handleActionConfirm(value?: string) {
  showActionModal.value = false
  if (!value || !projectStore.activeProject) return

  const basePath = projectStore.activeProject.path

  if (actionModalType.value === 'newFile') {
    const filePath = `${basePath}/${value}`
    const result = await window.electronAPI.createFile(filePath)
    if (result.success) {
      // Watcher will add it to tree
      setTimeout(() => fileStore.openFile(filePath), 100)
    } else {
      notify({ kind: 'error', scope: 'sidebar', message: `Could not create the file: ${result.error ?? 'unknown error'}` })
    }
  } else if (actionModalType.value === 'newFolder') {
    const folderPath = `${basePath}/${value}`
    // Watcher will add it to tree
    await window.electronAPI.createFolder(folderPath)
  }
}
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Section Header -->
    <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
      <div class="flex items-center gap-2">
        <button
          type="button"
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click.stop="handleBack"
          title="Back to projects"
        >
          <ArrowLeft class="w-4 h-4" />
        </button>
        <span class="text-[11px] font-semibold uppercase tracking-wide theme-text-muted"
          >Files</span
        >
      </div>
      <div class="flex items-center gap-1">
        <!-- Git branch indicator -->
        <div
          v-if="fileStore.isGitRepo"
          class="flex items-center gap-1 text-[10px] theme-text-muted mr-1"
          :title="`Branch: ${fileStore.gitBranch || 'detached'}`"
        >
          <GitBranch class="w-3 h-3" />
          <span class="max-w-[60px] truncate">{{ fileStore.gitBranch || 'detached' }}</span>
        </div>

        <!-- Toggle hidden file visibility -->
        <button
          type="button"
          class="w-6 h-6 flex items-center justify-center rounded transition-colors"
          :class="
            fileStore.showHidden
              ? 'theme-accent-bg'
              : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
          "
          :style="fileStore.showHidden ? { color: 'var(--accent-text)' } : {}"
          @click.stop="handleToggleHidden"
          :title="fileStore.showHidden ? 'Hide hidden files' : 'Show hidden files'"
        >
          <component :is="fileStore.showHidden ? Eye : EyeOff" class="w-3.5 h-3.5" />
        </button>

        <!-- Refresh button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="refreshTree"
          title="Refresh file tree"
          :disabled="fileStore.isLoading"
        >
          <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': fileStore.isLoading }" />
        </button>
      </div>
    </div>
    <NoticeBar scope="sidebar" :active="!uiStore.sidebarCollapsed" />

    <!-- Project Name -->
    <div
      class="flex items-center justify-between px-4 py-2 border-b theme-border theme-bg-secondary"
    >
      <div class="flex-1 min-w-0">
        <span class="text-xs font-medium theme-text-primary truncate block">
          {{ projectStore.activeProject?.name }}
        </span>
        <span class="text-[10px] theme-text-muted truncate block">
          {{ projectStore.activeProject?.path }}
        </span>
      </div>
      <button
        class="flex items-center justify-center gap-1 px-1.5 py-0.5 text-[10px] rounded transition-colors flex-shrink-0"
        :class="
          dockerModeLabel
            ? 'theme-accent-bg'
            : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
        "
        :style="dockerModeLabel ? { color: 'var(--accent-text)' } : {}"
        :title="
          dockerModeLabel ? `Running with ${dockerModeLabel}` : 'Configure execution environment'
        "
        @click="showDockerSettings = true"
      >
        <SlidersHorizontal class="w-5 h-5" />
        <span v-if="dockerModeLabel">{{ dockerModeLabel }}</span>
      </button>
    </div>

    <!-- Loading State -->
    <div
      v-if="fileStore.isLoading && fileStore.fileTree.length === 0"
      class="p-6 text-center theme-text-muted"
    >
      <RefreshCw class="w-5 h-5 mx-auto mb-2 animate-spin" />
      <span class="text-xs">Loading files...</span>
    </div>

    <!-- Empty State -->
    <div
      v-else-if="fileStore.fileTree.length === 0"
      class="flex-1 p-6 text-center theme-text-muted"
      @contextmenu="handleRootContextMenu"
    >
      <p class="text-xs">No files found</p>
      <p class="text-[10px] mt-1">Right-click to create a file or folder</p>
    </div>

    <!-- File Tree -->
    <div v-else class="flex-1 overflow-y-auto py-1 relative" @contextmenu="handleRootContextMenu">
      <FileTreeItem
        v-for="entry in visibleRootEntries"
        :key="entry.path"
        :entry="entry"
        :depth="0"
      />

      <!-- Refresh Overlay -->
      <div
        v-if="isRefreshing"
        class="absolute inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-10"
      >
        <RefreshCw class="w-5 h-5 animate-spin theme-text-muted" />
      </div>
    </div>

    <!-- Root Context Menu -->
    <ContextMenu
      :show="showContextMenu"
      :x="contextMenuX"
      :y="contextMenuY"
      :items="contextMenuItems"
      @close="showContextMenu = false"
    />

    <!-- File Action Modal -->
    <FileActionModal
      :show="showActionModal"
      :type="actionModalType"
      @close="showActionModal = false"
      @confirm="handleActionConfirm"
    />

    <!-- Docker Settings Modal -->
    <DockerSettingsModal
      :show="showDockerSettings"
      :project="projectStore.activeProject"
      @close="showDockerSettings = false"
      @saved="handleDockerSettingsSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSnippets } from '../../composables/useSnippets'
import type { Snippet, SnippetFolder } from '../../types'
import {
  Plus,
  Trash2,
  ChevronRight,
  Pencil,
  FolderPlus,
  FilePlus,
  FolderOpen
} from 'lucide-vue-next'
import SnippetModal from './SnippetModal.vue'
import FolderModal from './FolderModal.vue'
import ContextMenu from '../UI/ContextMenu.vue'
import DeleteConfirmModal from '../UI/DeleteConfirmModal.vue'
import { getFolderIconPath } from '../../utils/fileIcons'

// Icon paths
const snippetIconPath = './icons/files/php.svg'

const emit = defineEmits<{
  (e: 'insert', code: string): void
}>()

const {
  folders,
  rootSnippets,
  isLoading,
  saveSnippet,
  updateSnippet,
  deleteSnippet,
  moveSnippet,
  createFolder,
  renameFolder,
  deleteFolder,
  toggleFolder,
  isExpanded,
  getSnippetsInFolder
} = useSnippets()

// Modal state
const showSnippetModal = ref(false)
const showFolderModal = ref(false)
const editingSnippet = ref<Snippet | null>(null)
const editingFolder = ref<SnippetFolder | null>(null)
const newSnippetFolderId = ref<string | null>(null)

// Context menu state
const contextMenu = ref<{
  show: boolean
  x: number
  y: number
  type: 'folder' | 'snippet'
  item: SnippetFolder | Snippet | null
}>({
  show: false,
  x: 0,
  y: 0,
  type: 'folder',
  item: null
})

// Dropdown menu for + New button
const showNewMenu = ref(false)

// Delete confirmation modal state
const deleteModal = ref<{
  show: boolean
  type: 'snippet' | 'folder'
  id: number | string
  name: string
  snippetCount: number
}>({
  show: false,
  type: 'snippet',
  id: 0,
  name: '',
  snippetCount: 0
})

// ============ Snippet Methods ============

function handleInsert(snippet: Snippet): void {
  emit('insert', snippet.code)
}

function openNewSnippetModal(folderId: string | null = null): void {
  editingSnippet.value = null
  newSnippetFolderId.value = folderId
  showSnippetModal.value = true
  showNewMenu.value = false
}

function openEditSnippetModal(snippet: Snippet): void {
  editingSnippet.value = snippet
  newSnippetFolderId.value = snippet.folderId
  showSnippetModal.value = true
}

function closeSnippetModal(): void {
  showSnippetModal.value = false
  editingSnippet.value = null
  newSnippetFolderId.value = null
}

async function handleSaveSnippet(data: {
  title: string
  code: string
  folderId: string | null
}): Promise<void> {
  const plainData = {
    title: data.title,
    code: data.code,
    folderId: data.folderId
  }

  if (editingSnippet.value) {
    await updateSnippet(editingSnippet.value.id, plainData)
  } else {
    await saveSnippet(plainData)
  }
  closeSnippetModal()
}

function openDeleteSnippetModal(snippet: Snippet): void {
  deleteModal.value = {
    show: true,
    type: 'snippet',
    id: snippet.id,
    name: snippet.title,
    snippetCount: 0
  }
}

async function handleDeleteSnippet(id: number): Promise<void> {
  const snippet =
    rootSnippets.value.find((s) => s.id === id) ||
    folders.value.flatMap((f) => getSnippetsInFolder(f.id)).find((s) => s.id === id)
  if (snippet) {
    openDeleteSnippetModal(snippet)
  }
}

// ============ Folder Methods ============

function openNewFolderModal(): void {
  editingFolder.value = null
  showFolderModal.value = true
  showNewMenu.value = false
}

function openEditFolderModal(folder: SnippetFolder): void {
  editingFolder.value = folder
  showFolderModal.value = true
}

function closeFolderModal(): void {
  showFolderModal.value = false
  editingFolder.value = null
}

async function handleSaveFolder(name: string): Promise<void> {
  if (editingFolder.value) {
    await renameFolder(editingFolder.value.id, name)
  } else {
    await createFolder(name)
  }
  closeFolderModal()
}

function openDeleteFolderModal(folder: SnippetFolder): void {
  const snippetsInFolder = getSnippetsInFolder(folder.id)
  deleteModal.value = {
    show: true,
    type: 'folder',
    id: folder.id,
    name: folder.name,
    snippetCount: snippetsInFolder.length
  }
}

function handleDeleteFolder(id: string): void {
  const folder = folders.value.find((f) => f.id === id)
  if (folder) {
    openDeleteFolderModal(folder)
  }
}

async function confirmDelete(): Promise<void> {
  if (deleteModal.value.type === 'snippet') {
    await deleteSnippet(deleteModal.value.id as number)
  } else {
    await deleteFolder(deleteModal.value.id as string)
  }
  closeDeleteModal()
}

function closeDeleteModal(): void {
  deleteModal.value = {
    show: false,
    type: 'snippet',
    id: 0,
    name: '',
    snippetCount: 0
  }
}

const deleteModalTitle = computed(() =>
  deleteModal.value.type === 'snippet' ? 'Delete Snippet' : 'Delete Folder'
)

const deleteModalMessage = computed(() =>
  deleteModal.value.type === 'snippet'
    ? 'Are you sure you want to delete this snippet?'
    : 'Are you sure you want to delete this folder?'
)

const deleteModalWarning = computed(() => {
  if (deleteModal.value.type === 'folder' && deleteModal.value.snippetCount > 0) {
    return `This will delete ${deleteModal.value.snippetCount} snippet(s) inside the folder.`
  }
  return undefined
})

// ============ Context Menu ============

function handleContextMenu(
  event: MouseEvent,
  type: 'folder' | 'snippet',
  item: SnippetFolder | Snippet
): void {
  event.preventDefault()
  contextMenu.value = {
    show: true,
    x: event.clientX,
    y: event.clientY,
    type,
    item
  }
}

function closeContextMenu(): void {
  contextMenu.value = { show: false, x: 0, y: 0, type: 'folder', item: null }
}

const contextMenuItems = computed(() => {
  if (!contextMenu.value.item) return []

  if (contextMenu.value.type === 'folder') {
    const folder = contextMenu.value.item as SnippetFolder
    return [
      {
        label: 'New Snippet in Folder',
        icon: FilePlus,
        action: () => openNewSnippetModal(folder.id)
      },
      { label: 'Rename Folder', icon: Pencil, action: () => openEditFolderModal(folder) },
      {
        label: 'Delete Folder',
        icon: Trash2,
        action: () => handleDeleteFolder(folder.id),
        danger: true
      }
    ]
  } else {
    const snippet = contextMenu.value.item as Snippet
    return [
      { label: 'Edit Snippet', icon: Pencil, action: () => openEditSnippetModal(snippet) },
      {
        label: 'Move to Root',
        icon: FolderOpen,
        action: () => moveSnippet(snippet.id, null),
        hidden: !snippet.folderId
      },
      {
        label: 'Delete Snippet',
        icon: Trash2,
        action: () => handleDeleteSnippet(snippet.id),
        danger: true
      }
    ].filter((item) => !item.hidden)
  }
})

defineExpose({ openEditSnippetModal })
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Header -->
    <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
      <span class="text-[11px] font-semibold uppercase tracking-wide theme-text-muted"
        >Snippets</span
      >
      <div class="relative">
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="showNewMenu = !showNewMenu"
          title="New snippet or folder"
        >
          <Plus class="w-4 h-4" />
        </button>

        <!-- Dropdown menu -->
        <div
          v-if="showNewMenu"
          class="absolute right-0 top-full mt-1 w-36 py-1 rounded-md shadow-lg theme-bg-secondary border theme-border z-50"
        >
          <button
            class="w-full flex items-center gap-2 px-3 py-1.5 text-xs theme-text-primary hover:theme-bg-hover transition-colors"
            @click="openNewSnippetModal(null)"
          >
            <FilePlus class="w-4 h-4" />
            New Snippet
          </button>
          <button
            class="w-full flex items-center gap-2 px-3 py-1.5 text-xs theme-text-primary hover:theme-bg-hover transition-colors"
            @click="openNewFolderModal"
          >
            <FolderPlus class="w-4 h-4" />
            New Folder
          </button>
        </div>
      </div>
    </div>

    <!-- Click outside to close dropdown -->
    <div v-if="showNewMenu" class="fixed inset-0 z-40" @click="showNewMenu = false" />

    <!-- Tree content -->
    <div v-if="isLoading" class="p-6 text-center theme-text-muted text-sm">Loading...</div>
    <div
      v-else-if="folders.length === 0 && rootSnippets.length === 0"
      class="flex-1 flex flex-col items-center justify-center p-6 text-center theme-text-muted"
    >
      <p class="text-xs mb-3">No snippets yet</p>
      <button
        class="px-3 py-1.5 text-xs rounded theme-accent-bg transition-colors"
        style="color: var(--accent-text)"
        @click="openNewSnippetModal(null)"
      >
        Create Snippet
      </button>
    </div>
    <div v-else class="flex-1 overflow-y-auto py-1">
      <!-- Root-level snippets (depth 0) -->
      <div
        v-for="snippet in rootSnippets"
        :key="`snippet-${snippet.id}`"
        class="snippet-item group flex items-center gap-1.5 py-1.5 pr-2 cursor-pointer hover:theme-bg-active transition-colors duration-100"
        style="padding-left: 8px"
        @click="handleInsert(snippet)"
        @contextmenu="handleContextMenu($event, 'snippet', snippet)"
      >
        <!-- Spacer for alignment with folders (chevron space) -->
        <div class="w-4 h-4 flex-shrink-0" />
        <!-- Snippet icon -->
        <img :src="snippetIconPath" class="w-4 h-4 flex-shrink-0" alt="" />
        <span
          class="text-[12px] theme-text-primary truncate flex-1"
          style="font-weight: 500; opacity: 0.8"
          >{{ snippet.title }}</span
        >
        <button
          class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:theme-text-primary transition-all flex-shrink-0"
          @click.stop="openEditSnippetModal(snippet)"
          title="Edit"
        >
          <Pencil class="w-3 h-3" />
        </button>
        <button
          class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all flex-shrink-0"
          @click.stop="handleDeleteSnippet(snippet.id)"
          title="Delete"
        >
          <Trash2 class="w-3 h-3" />
        </button>
      </div>

      <!-- Folders with snippets -->
      <div v-for="folder in folders" :key="`folder-${folder.id}`" class="snippet-item">
        <!-- Folder header (depth 0) -->
        <div
          class="group flex items-center gap-1.5 py-1.5 pr-2 cursor-pointer hover:theme-bg-active transition-colors duration-100"
          style="padding-left: 8px"
          @click="toggleFolder(folder.id)"
          @contextmenu="handleContextMenu($event, 'folder', folder)"
        >
          <!-- Chevron -->
          <div class="w-4 h-4 flex items-center justify-center flex-shrink-0">
            <ChevronRight
              class="w-3 h-3 transition-transform duration-150"
              :class="{ 'rotate-90': isExpanded(folder.id) }"
              style="color: var(--text-muted)"
            />
          </div>
          <!-- Folder icon -->
          <img
            :src="getFolderIconPath(folder.name, isExpanded(folder.id))"
            class="w-4 h-4 flex-shrink-0"
            alt=""
          />
          <span class="text-[12px] theme-text-primary truncate flex-1" style="font-weight: 500">{{
            folder.name
          }}</span>
          <button
            class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all flex-shrink-0"
            @click.stop="handleDeleteFolder(folder.id)"
            title="Delete folder"
          >
            <Trash2 class="w-3 h-3" />
          </button>
        </div>

        <!-- Folder contents (depth 1 = 20px padding) -->
        <div v-if="isExpanded(folder.id)">
          <div
            v-for="snippet in getSnippetsInFolder(folder.id)"
            :key="`snippet-${snippet.id}`"
            class="group flex items-center gap-1.5 py-1.5 pr-2 cursor-pointer hover:theme-bg-active transition-colors duration-100"
            style="padding-left: 20px"
            @click="handleInsert(snippet)"
            @contextmenu="handleContextMenu($event, 'snippet', snippet)"
          >
            <!-- Spacer for alignment -->
            <div class="w-4 h-4 flex-shrink-0" />
            <!-- Snippet icon -->
            <img :src="snippetIconPath" class="w-4 h-4 flex-shrink-0" alt="" />
            <span
              class="text-[12px] theme-text-primary truncate flex-1"
              style="font-weight: 500; opacity: 0.8"
              >{{ snippet.title }}</span
            >
            <button
              class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:theme-text-primary transition-all flex-shrink-0"
              @click.stop="openEditSnippetModal(snippet)"
              title="Edit"
            >
              <Pencil class="w-3 h-3" />
            </button>
            <button
              class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all flex-shrink-0"
              @click.stop="handleDeleteSnippet(snippet.id)"
              title="Delete"
            >
              <Trash2 class="w-3 h-3" />
            </button>
          </div>

          <!-- Empty folder message -->
          <div
            v-if="getSnippetsInFolder(folder.id).length === 0"
            class="py-1.5 text-[11px] theme-text-muted italic"
            style="padding-left: 44px"
          >
            Empty folder
          </div>
        </div>
      </div>
    </div>

    <!-- Context Menu -->
    <ContextMenu
      :show="contextMenu.show"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :items="contextMenuItems"
      @close="closeContextMenu"
    />

    <!-- Snippet Modal -->
    <SnippetModal
      :show="showSnippetModal"
      :snippet="editingSnippet ?? undefined"
      :folders="folders"
      :initial-folder-id="newSnippetFolderId"
      @close="closeSnippetModal"
      @save="handleSaveSnippet"
    />

    <!-- Folder Modal -->
    <FolderModal
      :show="showFolderModal"
      :folder="editingFolder ?? undefined"
      @close="closeFolderModal"
      @save="handleSaveFolder"
    />

    <!-- Delete Confirmation Modal -->
    <DeleteConfirmModal
      :show="deleteModal.show"
      :title="deleteModalTitle"
      :message="deleteModalMessage"
      :item-name="deleteModal.name"
      :warning="deleteModalWarning"
      @close="closeDeleteModal"
      @confirm="confirmDelete"
    />
  </div>
</template>

<style scoped>
.snippet-item {
  user-select: none;
  -webkit-user-select: none;
}
</style>

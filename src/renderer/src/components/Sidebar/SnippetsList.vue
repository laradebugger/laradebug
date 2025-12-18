<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSnippets } from '../../composables/useSnippets'
import type { Snippet, SnippetFolder } from '../../types'
import {
  Plus,
  Trash2,
  ChevronRight,
  FolderOpen,
  FolderClosed,
  Pencil,
  FolderPlus,
  FilePlus
} from 'lucide-vue-next'
import SnippetModal from './SnippetModal.vue'
import FolderModal from './FolderModal.vue'
import ContextMenu from '../UI/ContextMenu.vue'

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

async function handleSaveSnippet(data: { title: string; code: string; folderId: string | null }): Promise<void> {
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

async function handleDeleteSnippet(id: number): Promise<void> {
  if (confirm('Delete this snippet?')) {
    await deleteSnippet(id)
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

async function handleDeleteFolder(id: string): Promise<void> {
  const snippetsInFolder = getSnippetsInFolder(id)
  const message =
    snippetsInFolder.length > 0
      ? `Delete this folder and ${snippetsInFolder.length} snippet(s) inside?`
      : 'Delete this folder?'

  if (confirm(message)) {
    await deleteFolder(id)
  }
}

// ============ Context Menu ============

function handleContextMenu(event: MouseEvent, type: 'folder' | 'snippet', item: SnippetFolder | Snippet): void {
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
      { label: 'New Snippet in Folder', icon: FilePlus, action: () => openNewSnippetModal(folder.id) },
      { label: 'Rename Folder', icon: Pencil, action: () => openEditFolderModal(folder) },
      { label: 'Delete Folder', icon: Trash2, action: () => handleDeleteFolder(folder.id), danger: true }
    ]
  } else {
    const snippet = contextMenu.value.item as Snippet
    return [
      { label: 'Edit Snippet', icon: Pencil, action: () => openEditSnippetModal(snippet) },
      { label: 'Move to Root', icon: FolderOpen, action: () => moveSnippet(snippet.id, null), hidden: !snippet.folderId },
      { label: 'Delete Snippet', icon: Trash2, action: () => handleDeleteSnippet(snippet.id), danger: true }
    ].filter(item => !item.hidden)
  }
})

// ============ Helpers ============

function getFirstLine(code: string): string {
  const firstLine = code.split('\n')[0].trim()
  return firstLine.length > 40 ? firstLine.slice(0, 40) + '...' : firstLine
}

function highlightCode(code: string): string {
  const tokens: { type: string; value: string }[] = []
  let remaining = code

  const patterns: [RegExp, string][] = [
    [/^(\$[a-zA-Z_]\w*)/, 'variable'],
    [/^('[^']*')/, 'string'],
    [/^("[^"]*")/, 'string'],
    [/^(->|::)/, 'operator'],
    [
      /^\b(new|return|if|else|foreach|for|while|class|function|public|private|protected|static|use|namespace|extends|implements|true|false|null)\b/,
      'keyword'
    ],
    [/^([A-Z][a-zA-Z0-9_]*)/, 'class'],
    [/^(\d+)/, 'number'],
    [/^([a-z_][a-zA-Z0-9_]*)/, 'identifier'],
    [/^(\s+)/, 'whitespace'],
    [/^(.)/, 'other']
  ]

  while (remaining.length > 0) {
    let matched = false
    for (const [pattern, type] of patterns) {
      const match = remaining.match(pattern)
      if (match) {
        tokens.push({ type, value: match[1] })
        remaining = remaining.slice(match[1].length)
        matched = true
        break
      }
    }
    if (!matched) {
      tokens.push({ type: 'other', value: remaining[0] })
      remaining = remaining.slice(1)
    }
  }

  const colorMap: Record<string, string> = {
    variable: 'text-red-400',
    string: 'text-green-400',
    keyword: 'text-purple-400',
    class: 'text-cyan-400',
    number: 'text-amber-400',
    operator: 'text-zinc-500'
  }

  return tokens
    .map((token) => {
      const escaped = token.value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      const colorClass = colorMap[token.type]
      if (colorClass) {
        return `<span class="${colorClass}">${escaped}</span>`
      }
      return escaped
    })
    .join('')
}

function isLastInFolder(index: number, folderId: string): boolean {
  const snippetsInFolder = getSnippetsInFolder(folderId)
  return index === snippetsInFolder.length - 1
}
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Header -->
    <div class="flex items-center justify-between px-3 py-2 border-b theme-border">
      <span class="text-xs font-medium theme-text-secondary">Snippets</span>
      <div class="relative">
        <button
          class="flex items-center gap-1 px-2 py-1 text-[10px] rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="showNewMenu = !showNewMenu"
        >
          <Plus class="w-3 h-3" />
          New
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
            <FilePlus class="w-3.5 h-3.5" />
            New Snippet
          </button>
          <button
            class="w-full flex items-center gap-2 px-3 py-1.5 text-xs theme-text-primary hover:theme-bg-hover transition-colors"
            @click="openNewFolderModal"
          >
            <FolderPlus class="w-3.5 h-3.5" />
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
      <p class="text-sm mb-3">No snippets yet</p>
      <button
        class="px-3 py-1.5 text-xs rounded theme-accent-bg transition-colors"
        style="color: var(--accent-text)"
        @click="openNewSnippetModal(null)"
      >
        Create Snippet
      </button>
    </div>
    <div v-else class="flex-1 overflow-y-auto py-1">
      <!-- Root-level snippets -->
      <div
        v-for="snippet in rootSnippets"
        :key="`snippet-${snippet.id}`"
        class="group flex items-center gap-1.5 px-3 py-1 cursor-pointer hover:theme-bg-active transition-colors rounded-sm mx-1"
        @click="handleInsert(snippet)"
        @contextmenu="handleContextMenu($event, 'snippet', snippet)"
      >
        <span class="text-[11px] theme-text-secondary truncate flex-1">{{ snippet.title }}</span>
        <button
          class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all"
          @click.stop="handleDeleteSnippet(snippet.id)"
          title="Delete"
        >
          <Trash2 class="w-2.5 h-2.5" />
        </button>
      </div>

      <!-- Folders with snippets -->
      <div v-for="folder in folders" :key="`folder-${folder.id}`" class="folder-group">
        <!-- Folder header -->
        <div
          class="group flex items-center gap-1.5 px-2 py-1 cursor-pointer hover:theme-bg-active transition-colors rounded-sm mx-1"
          @click="toggleFolder(folder.id)"
          @contextmenu="handleContextMenu($event, 'folder', folder)"
        >
          <ChevronRight
            class="w-3 h-3 theme-text-muted/60 transition-transform duration-150"
            :class="{ 'rotate-90': isExpanded(folder.id) }"
          />
          <component
            :is="isExpanded(folder.id) ? FolderOpen : FolderClosed"
            class="w-3.5 h-3.5 text-amber-500/80"
          />
          <span class="text-[11px] font-medium theme-text-primary truncate flex-1">{{ folder.name }}</span>
          <button
            class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all"
            @click.stop="handleDeleteFolder(folder.id)"
            title="Delete folder"
          >
            <Trash2 class="w-2.5 h-2.5" />
          </button>
        </div>

        <!-- Folder contents -->
        <div v-if="isExpanded(folder.id)" class="folder-contents mt-0.5 mb-1">
          <div
            v-for="snippet in getSnippetsInFolder(folder.id)"
            :key="`snippet-${snippet.id}`"
            class="group flex items-center gap-2 pl-7 pr-2 py-1.5 cursor-pointer hover:theme-bg-active transition-colors rounded-sm mx-1"
            @click="handleInsert(snippet)"
            @contextmenu="handleContextMenu($event, 'snippet', snippet)"
          >
            <!-- Snippet title only -->
            <span class="text-[11px] theme-text-secondary truncate flex-1">{{ snippet.title }}</span>

            <!-- Actions -->
            <button
              class="w-4 h-4 flex items-center justify-center rounded opacity-0 group-hover:opacity-100 theme-text-muted hover:text-red-400 transition-all flex-shrink-0"
              @click.stop="handleDeleteSnippet(snippet.id)"
              title="Delete"
            >
              <Trash2 class="w-2.5 h-2.5" />
            </button>
          </div>

          <!-- Empty folder message -->
          <div
            v-if="getSnippetsInFolder(folder.id).length === 0"
            class="pl-7 pr-3 py-1.5 text-[10px] theme-text-muted/50 italic"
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
  </div>
</template>

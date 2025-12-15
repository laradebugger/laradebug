<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { Search } from 'lucide-vue-next'
import { useFileStore } from '../../stores/fileStore'
import { getFileIconPath } from '../../utils/fileIcons'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

interface SearchResult {
  name: string
  path: string
}

const fileStore = useFileStore()
const searchQuery = ref('')
const selectedIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)
const searchResults = ref<SearchResult[]>([])
const isSearching = ref(false)

// Debounced search
let searchTimeout: ReturnType<typeof setTimeout> | null = null

async function performSearch(query: string) {
  if (!query.trim() || !fileStore.currentProjectPath) {
    searchResults.value = []
    return
  }

  isSearching.value = true
  try {
    const results = await window.electronAPI.searchFiles(fileStore.currentProjectPath, query)
    searchResults.value = results.slice(0, 50) // Limit results
  } catch (error) {
    console.error('Search failed:', error)
    searchResults.value = []
  } finally {
    isSearching.value = false
  }
}

// Watch search query with debounce
watch(searchQuery, (newQuery) => {
  if (searchTimeout) {
    clearTimeout(searchTimeout)
  }
  searchTimeout = setTimeout(() => {
    performSearch(newQuery)
  }, 250)
})

// Reset selection when results change
watch(searchResults, () => {
  selectedIndex.value = 0
})

// Focus input when modal opens
watch(
  () => props.show,
  async (isOpen) => {
    if (isOpen) {
      searchQuery.value = ''
      searchResults.value = []
      selectedIndex.value = 0
      await nextTick()
      inputRef.value?.focus()
    }
  }
)

function handleSelect(file: SearchResult) {
  fileStore.openFile(file.path)
  emit('close')
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = Math.min(selectedIndex.value + 1, searchResults.value.length - 1)
    scrollToSelected()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = Math.max(selectedIndex.value - 1, 0)
    scrollToSelected()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const selectedFile = searchResults.value[selectedIndex.value]
    if (selectedFile) {
      handleSelect(selectedFile)
    }
  } else if (e.key === 'Escape') {
    emit('close')
  }
}

function scrollToSelected() {
  nextTick(() => {
    const selected = document.querySelector('.file-result.selected')
    selected?.scrollIntoView({ block: 'nearest' })
  })
}

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

// Get relative path from project root
function getRelativePath(fullPath: string): string {
  if (!fileStore.currentProjectPath) return fullPath
  return fullPath.replace(fileStore.currentProjectPath + '/', '')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-xl overflow-hidden"
        >
          <!-- Search Input -->
          <div class="flex items-center gap-3 px-4 py-3 border-b theme-border">
            <Search class="w-4 h-4 theme-text-muted flex-shrink-0" />
            <input
              ref="inputRef"
              v-model="searchQuery"
              type="text"
              placeholder="Search files..."
              class="flex-1 bg-transparent border-none outline-none text-sm theme-text-primary placeholder:theme-text-muted"
              @keydown="handleKeydown"
            />
          </div>

          <!-- Results -->
          <div class="max-h-[50vh] overflow-auto">
            <div v-if="isSearching" class="px-4 py-8 text-center theme-text-muted text-sm">
              Searching...
            </div>
            <div
              v-else-if="searchQuery && searchResults.length === 0"
              class="px-4 py-8 text-center theme-text-muted text-sm"
            >
              No files found
            </div>
            <div v-else-if="!searchQuery" class="px-4 py-8 text-center theme-text-muted text-sm">
              Type to search files...
            </div>
            <div
              v-for="(file, index) in searchResults"
              :key="file.path"
              class="file-result flex items-center gap-3 px-4 py-2 cursor-pointer transition-colors"
              :class="{
                'selected theme-bg-active': index === selectedIndex,
                'hover:theme-bg-hover': index !== selectedIndex
              }"
              @click="handleSelect(file)"
              @mouseenter="selectedIndex = index"
            >
              <img :src="getFileIconPath(file.name)" class="w-4 h-4 flex-shrink-0" alt="" />
              <div class="flex-1 min-w-0">
                <div class="text-sm font-medium theme-text-primary truncate">{{ file.name }}</div>
                <div class="text-xs theme-text-muted truncate">
                  {{ getRelativePath(file.path) }}
                </div>
              </div>
            </div>
          </div>

          <!-- Footer hint -->
          <div class="px-4 py-2 border-t theme-border theme-bg-primary">
            <div class="flex items-center gap-4 text-xs theme-text-muted">
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↑↓</kbd> navigate</span>
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↵</kbd> open</span>
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">esc</kbd> close</span>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.15s ease;
}

.modal-enter-active > div,
.modal-leave-active > div {
  transition: transform 0.15s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from > div,
.modal-leave-to > div {
  transform: translateY(-10px);
}
</style>

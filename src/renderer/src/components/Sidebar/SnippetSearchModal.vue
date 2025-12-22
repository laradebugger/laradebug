<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { Search, FolderClosed } from 'lucide-vue-next'
import { useSnippets } from '../../composables/useSnippets'
import type { Snippet } from '../../types'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
  insert: [code: string]
}>()

const { snippets, getFolderById } = useSnippets()

const searchQuery = ref('')
const selectedIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

// Filtered snippets based on search query
const filteredSnippets = computed(() => {
  if (!searchQuery.value.trim()) {
    return snippets.value
  }
  const q = searchQuery.value.toLowerCase()
  return snippets.value.filter(
    (s) => s.title.toLowerCase().includes(q) || s.code.toLowerCase().includes(q)
  )
})

// Reset selection when results change
watch(filteredSnippets, () => {
  selectedIndex.value = 0
})

// Focus input when modal opens
watch(
  () => props.show,
  async (isOpen) => {
    if (isOpen) {
      searchQuery.value = ''
      selectedIndex.value = 0
      await nextTick()
      inputRef.value?.focus()
    }
  }
)

function handleSelect(snippet: Snippet) {
  emit('insert', snippet.code)
  emit('close')
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'ArrowDown') {
    e.preventDefault()
    selectedIndex.value = Math.min(selectedIndex.value + 1, filteredSnippets.value.length - 1)
    scrollToSelected()
  } else if (e.key === 'ArrowUp') {
    e.preventDefault()
    selectedIndex.value = Math.max(selectedIndex.value - 1, 0)
    scrollToSelected()
  } else if (e.key === 'Enter') {
    e.preventDefault()
    const selectedSnippet = filteredSnippets.value[selectedIndex.value]
    if (selectedSnippet) {
      handleSelect(selectedSnippet)
    }
  } else if (e.key === 'Escape') {
    emit('close')
  }
}

function scrollToSelected() {
  nextTick(() => {
    const selected = document.querySelector('.snippet-result.selected')
    selected?.scrollIntoView({ block: 'nearest' })
  })
}

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

// Get folder name for a snippet
function getFolderName(folderId: string | null): string | null {
  if (!folderId) return null
  const folder = getFolderById(folderId)
  return folder?.name ?? null
}

// Get first line of code for preview
function getFirstLine(code: string): string {
  const firstLine = code.split('\n')[0].trim()
  return firstLine.length > 60 ? firstLine.slice(0, 60) + '...' : firstLine
}

// Simple syntax highlighting for PHP code preview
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
              placeholder="Search snippets..."
              class="flex-1 bg-transparent border-none outline-none text-sm theme-text-primary placeholder:theme-text-muted"
              @keydown="handleKeydown"
            />
          </div>

          <!-- Results -->
          <div class="max-h-[50vh] overflow-auto">
            <div
              v-if="filteredSnippets.length === 0 && searchQuery"
              class="px-4 py-8 text-center theme-text-muted text-sm"
            >
              No snippets found
            </div>
            <div
              v-else-if="filteredSnippets.length === 0"
              class="px-4 py-8 text-center theme-text-muted text-sm"
            >
              No snippets yet. Create some first!
            </div>
            <div
              v-for="(snippet, index) in filteredSnippets"
              :key="snippet.id"
              class="snippet-result px-4 py-2.5 cursor-pointer transition-colors border-b theme-border last:border-b-0"
              :class="{
                'selected theme-bg-active': index === selectedIndex,
                'hover:theme-bg-hover': index !== selectedIndex
              }"
              @click="handleSelect(snippet)"
              @mouseenter="selectedIndex = index"
            >
              <!-- Title with folder -->
              <div class="flex items-center gap-2 mb-1">
                <template v-if="getFolderName(snippet.folderId)">
                  <FolderClosed class="w-3 h-3 text-amber-500 flex-shrink-0" />
                  <span class="text-xs theme-text-muted">{{
                    getFolderName(snippet.folderId)
                  }}</span>
                  <span class="text-xs theme-text-muted">/</span>
                </template>
                <span class="text-sm font-medium theme-text-primary truncate">{{
                  snippet.title
                }}</span>
              </div>

              <!-- Code preview -->
              <code
                class="block text-xs font-mono theme-text-muted truncate"
                v-html="highlightCode(getFirstLine(snippet.code))"
              />
            </div>
          </div>

          <!-- Footer hint -->
          <div class="px-4 py-2 border-t theme-border theme-bg-primary">
            <div class="flex items-center gap-4 text-xs theme-text-muted">
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↑↓</kbd> navigate</span>
              <span><kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">↵</kbd> insert</span>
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

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSnippets } from '../../composables/useSnippets'
import type { Snippet } from '../../types'
import { Plus, Code, Trash2 } from 'lucide-vue-next'
import SnippetModal from './SnippetModal.vue'

const emit = defineEmits<{
  (e: 'insert', code: string): void
}>()

const {
  filteredSnippets,
  tags,
  isLoading,
  searchQuery,
  selectedTag,
  saveSnippet,
  deleteSnippet,
  setSearchQuery,
  setSelectedTag,
  clearFilters,
  loadSnippets
} = useSnippets()

const showModal = ref(false)
const editingSnippet = ref<Snippet | null>(null)

const hasFilters = computed(() => searchQuery.value.trim() || selectedTag.value)

function handleSearch(event: Event): void {
  const target = event.target as HTMLInputElement
  setSearchQuery(target.value)
}

function handleTagClick(tag: string): void {
  if (selectedTag.value === tag) {
    setSelectedTag(null)
  } else {
    setSelectedTag(tag)
  }
}

function handleInsert(snippet: Snippet): void {
  emit('insert', snippet.code)
}

function openNewModal(): void {
  editingSnippet.value = null
  showModal.value = true
}

function closeModal(): void {
  showModal.value = false
  editingSnippet.value = null
}

async function handleSave(data: { title: string; code: string; tags: string[] }): Promise<void> {
  // Ensure plain data for IPC serialization
  const plainData = {
    title: data.title,
    code: data.code,
    tags: Array.isArray(data.tags) ? [...data.tags] : []
  }
  await saveSnippet(plainData)
  closeModal()
}

async function handleDelete(id: number): Promise<void> {
  if (confirm('Delete this snippet?')) {
    await deleteSnippet(id)
  }
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

// Get first line of code for preview
function getFirstLine(code: string): string {
  const firstLine = code.split('\n')[0].trim()
  return firstLine.length > 50 ? firstLine.slice(0, 50) + '...' : firstLine
}

// Simple syntax highlighting for PHP code preview
function highlightCode(code: string): string {
  // Use placeholders to avoid replacing parts of our own HTML
  const tokens: { type: string; value: string }[] = []
  let remaining = code

  // Tokenize the code first
  const patterns: [RegExp, string][] = [
    [/^(\$[a-zA-Z_]\w*)/, 'variable'],
    [/^('[^']*')/, 'string'],
    [/^("[^"]*")/, 'string'],
    [/^(->|::)/, 'operator'],
    [/^\b(new|return|if|else|foreach|for|while|class|function|public|private|protected|static|use|namespace|extends|implements|true|false|null)\b/, 'keyword'],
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

  // Now render with colors
  const colorMap: Record<string, string> = {
    variable: 'text-red-400',
    string: 'text-green-400',
    keyword: 'text-purple-400',
    class: 'text-cyan-400',
    number: 'text-amber-400',
    operator: 'text-zinc-500'
  }

  return tokens.map(token => {
    const escaped = token.value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')

    const colorClass = colorMap[token.type]
    if (colorClass) {
      return `<span class="${colorClass}">${escaped}</span>`
    }
    return escaped
  }).join('')
}
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden">
    <!-- Search -->
    <div class="px-3 py-2">
      <input
        type="text"
        placeholder="Search snippets..."
        :value="searchQuery"
        @input="handleSearch"
        class="w-full px-2.5 py-1.5 text-xs bg-zinc-950 border border-zinc-700 rounded text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-400"
      />
    </div>

    <!-- Tag filter -->
    <div v-if="tags.length > 0" class="flex flex-wrap gap-1 px-3 pb-2">
      <button
        v-for="tag in tags"
        :key="tag"
        class="px-2 py-0.5 text-[10px] rounded-full transition-colors"
        :class="selectedTag === tag
          ? 'bg-amber-400 text-zinc-900'
          : 'bg-zinc-800 text-zinc-400 hover:bg-zinc-700'"
        @click="handleTagClick(tag)"
      >
        {{ tag }}
      </button>
      <button
        v-if="hasFilters"
        class="px-2 py-0.5 text-[10px] rounded-full border border-zinc-700 text-zinc-500 hover:border-zinc-500 transition-colors"
        @click="clearFilters"
      >
        Clear
      </button>
    </div>

    <!-- Snippets list -->
    <div v-if="isLoading" class="p-6 text-center text-zinc-500 text-sm">
      Loading...
    </div>
    <div v-else-if="filteredSnippets.length === 0" class="flex-1 flex flex-col items-center justify-center p-6 text-center text-zinc-500">
      <p class="text-sm mb-3">{{ hasFilters ? 'No matching snippets' : 'No snippets yet' }}</p>
      <button
        v-if="!hasFilters"
        class="px-3 py-1.5 text-xs rounded bg-amber-400 text-zinc-900 hover:bg-amber-300 transition-colors"
        @click="openNewModal"
      >
        Create Snippet
      </button>
    </div>
    <ul v-else class="flex-1 overflow-y-auto p-2">
      <li
        v-for="snippet in filteredSnippets"
        :key="snippet.id"
        class="group py-2 border-b border-zinc-800 hover:bg-zinc-800/50 transition-colors cursor-pointer px-1 -mx-1 rounded"
        @click="handleInsert(snippet)"
      >
        <div class="flex justify-between items-center gap-2">
          <span class="text-[12px] font-medium text-zinc-200 truncate">{{ snippet.title }}</span>
          <div class="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
            <button
              class="w-5 h-5 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-700 hover:text-zinc-200 transition-colors"
              @click.stop="handleInsert(snippet)"
              title="Insert into editor"
            >
              <Code class="w-3 h-3" />
            </button>
            <button
              class="w-5 h-5 flex items-center justify-center rounded text-zinc-400 hover:bg-red-500/20 hover:text-red-400 transition-colors"
              @click.stop="handleDelete(snippet.id)"
              title="Delete"
            >
              <Trash2 class="w-3 h-3" />
            </button>
          </div>
        </div>
        <code
          class="block text-[11px] font-mono text-zinc-500 truncate mt-0.5"
          v-html="highlightCode(getFirstLine(snippet.code))"
        />
      </li>
    </ul>

    <!-- Add button -->
    <div class="p-2 border-t border-zinc-800">
      <button
        class="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs rounded bg-zinc-800 text-zinc-300 hover:bg-zinc-700 hover:text-zinc-100 transition-colors"
        @click="openNewModal"
      >
        <Plus class="w-3.5 h-3.5" />
        New Snippet
      </button>
    </div>

    <!-- Modal -->
    <SnippetModal
      :show="showModal"
      :snippet="editingSnippet ?? undefined"
      @close="closeModal"
      @save="handleSave"
    />
  </div>
</template>


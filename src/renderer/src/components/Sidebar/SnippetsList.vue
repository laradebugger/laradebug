<script setup lang="ts">
import { ref, computed } from 'vue'
import { useSnippets } from '../../composables/useSnippets'
import type { Snippet } from '../../types'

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

const showNewForm = ref(false)
const newTitle = ref('')
const newCode = ref('')
const newTags = ref('')
const editingId = ref<number | null>(null)
const editTitle = ref('')
const editTags = ref('')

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

async function handleSave(): Promise<void> {
  if (!newTitle.value.trim() || !newCode.value.trim()) return

  const tagsArray = newTags.value
    .split(',')
    .map(t => t.trim())
    .filter(t => t.length > 0)

  await saveSnippet({
    title: newTitle.value.trim(),
    code: newCode.value,
    tags: tagsArray
  })

  // Reset form
  showNewForm.value = false
  newTitle.value = ''
  newCode.value = ''
  newTags.value = ''
}

function handleCancelNew(): void {
  showNewForm.value = false
  newTitle.value = ''
  newCode.value = ''
  newTags.value = ''
}

async function handleDelete(id: number): Promise<void> {
  if (confirm('Delete this snippet?')) {
    await deleteSnippet(id)
  }
}

function startEditing(snippet: Snippet): void {
  editingId.value = snippet.id
  editTitle.value = snippet.title
  editTags.value = snippet.tags.join(', ')
}

function cancelEditing(): void {
  editingId.value = null
  editTitle.value = ''
  editTags.value = ''
}

function formatDate(dateStr: string): string {
  const date = new Date(dateStr)
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
</script>

<template>
  <div class="snippets-list">
    <div class="snippets-header">
      <h3>Snippets</h3>
      <button class="btn-icon" @click="showNewForm = !showNewForm" title="New snippet">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M14 7H9V2H7v5H2v2h5v5h2V9h5z"/>
        </svg>
      </button>
    </div>

    <!-- Search -->
    <div class="search-box">
      <input
        type="text"
        placeholder="Search snippets..."
        :value="searchQuery"
        @input="handleSearch"
      />
    </div>

    <!-- Tag filter -->
    <div v-if="tags.length > 0" class="tag-filter">
      <button
        v-for="tag in tags"
        :key="tag"
        class="tag"
        :class="{ active: selectedTag === tag }"
        @click="handleTagClick(tag)"
      >
        {{ tag }}
      </button>
      <button v-if="hasFilters" class="clear-filters" @click="clearFilters">
        Clear
      </button>
    </div>

    <!-- New snippet form -->
    <div v-if="showNewForm" class="new-snippet-form">
      <input
        v-model="newTitle"
        type="text"
        placeholder="Title"
        class="form-input"
      />
      <textarea
        v-model="newCode"
        placeholder="Code..."
        class="form-textarea"
        rows="4"
      ></textarea>
      <input
        v-model="newTags"
        type="text"
        placeholder="Tags (comma separated)"
        class="form-input"
      />
      <div class="form-actions">
        <button class="btn btn-sm btn-secondary" @click="handleCancelNew">Cancel</button>
        <button class="btn btn-sm btn-primary" @click="handleSave">Save</button>
      </div>
    </div>

    <!-- Snippets list -->
    <div v-if="isLoading" class="loading">Loading...</div>
    <div v-else-if="filteredSnippets.length === 0" class="empty">
      {{ hasFilters ? 'No matching snippets' : 'No snippets yet' }}
    </div>
    <div v-else class="snippets">
      <div
        v-for="snippet in filteredSnippets"
        :key="snippet.id"
        class="snippet-item"
      >
        <div class="snippet-header">
          <span class="snippet-title">{{ snippet.title }}</span>
          <span class="snippet-date">{{ formatDate(snippet.createdAt) }}</span>
        </div>
        <pre class="snippet-code">{{ snippet.code.slice(0, 100) }}{{ snippet.code.length > 100 ? '...' : '' }}</pre>
        <div v-if="snippet.tags.length > 0" class="snippet-tags">
          <span v-for="tag in snippet.tags" :key="tag" class="tag small">{{ tag }}</span>
        </div>
        <div class="snippet-actions">
          <button class="btn-icon" @click="handleInsert(snippet)" title="Insert into editor">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M4 8.5v-1h8v1H4zM4 5.5v-1h8v1H4zM4 11.5v-1h8v1H4z"/>
            </svg>
          </button>
          <button class="btn-icon danger" @click="handleDelete(snippet.id)" title="Delete">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
              <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6z"/>
              <path fill-rule="evenodd" d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118zM2.5 3V2h11v1h-11z"/>
            </svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.snippets-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.snippets-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px;
  border-bottom: 1px solid var(--border-color);
}

.snippets-header h3 {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  color: var(--text-secondary);
  margin: 0;
}

.search-box {
  padding: 8px 12px;
}

.search-box input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 12px;
}

.search-box input:focus {
  outline: none;
  border-color: var(--accent-color);
}

.tag-filter {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 0 12px 8px;
}

.tag {
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--bg-tertiary);
  color: var(--text-secondary);
  font-size: 11px;
  border: none;
  cursor: pointer;
  transition: all 0.15s;
}

.tag:hover {
  background: var(--border-color);
}

.tag.active {
  background: var(--accent-color);
  color: white;
}

.tag.small {
  padding: 1px 6px;
  font-size: 10px;
}

.clear-filters {
  padding: 2px 8px;
  border-radius: 10px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  border: 1px solid var(--border-color);
  cursor: pointer;
}

.clear-filters:hover {
  border-color: var(--text-secondary);
}

.new-snippet-form {
  padding: 12px;
  border-bottom: 1px solid var(--border-color);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-input {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 12px;
}

.form-input:focus {
  outline: none;
  border-color: var(--accent-color);
}

.form-textarea {
  width: 100%;
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 12px;
  font-family: 'SF Mono', 'Fira Code', monospace;
  resize: vertical;
}

.form-textarea:focus {
  outline: none;
  border-color: var(--accent-color);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.btn-sm {
  padding: 4px 12px;
  font-size: 12px;
}

.snippets {
  flex: 1;
  overflow-y: auto;
  padding: 8px 0;
}

.snippet-item {
  padding: 10px 12px;
  border-bottom: 1px solid var(--border-color);
  cursor: pointer;
  transition: background 0.15s;
}

.snippet-item:hover {
  background: var(--bg-tertiary);
}

.snippet-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.snippet-title {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}

.snippet-date {
  font-size: 10px;
  color: var(--text-tertiary);
}

.snippet-code {
  font-size: 11px;
  font-family: 'SF Mono', 'Fira Code', monospace;
  color: var(--text-secondary);
  background: var(--bg-primary);
  padding: 6px 8px;
  border-radius: 4px;
  margin: 4px 0;
  overflow: hidden;
  white-space: pre-wrap;
  word-break: break-all;
}

.snippet-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 6px;
}

.snippet-actions {
  display: flex;
  justify-content: flex-end;
  gap: 4px;
  margin-top: 6px;
  opacity: 0;
  transition: opacity 0.15s;
}

.snippet-item:hover .snippet-actions {
  opacity: 1;
}

.btn-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s;
}

.btn-icon:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.btn-icon.danger:hover {
  background: rgba(239, 68, 68, 0.1);
  color: #ef4444;
}

.loading, .empty {
  padding: 24px;
  text-align: center;
  color: var(--text-secondary);
  font-size: 13px;
}
</style>

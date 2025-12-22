<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import Modal from '../UI/Modal.vue'
import type { Snippet, SnippetFolder } from '../../types'
import { FolderClosed } from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
  snippet?: Snippet
  folders: SnippetFolder[]
  initialFolderId?: string | null
}>()

const emit = defineEmits<{
  close: []
  save: [data: { title: string; code: string; folderId: string | null }]
}>()

const title = ref('')
const code = ref('')
const folderId = ref<string | null>(null)
const titleInputRef = ref<HTMLInputElement | null>(null)

// Reset form and focus input when modal opens
watch(
  () => props.show,
  async (show) => {
    if (show) {
      if (props.snippet) {
        title.value = props.snippet.title
        code.value = props.snippet.code
        folderId.value = props.snippet.folderId
      } else {
        title.value = ''
        code.value = ''
        folderId.value = props.initialFolderId ?? null
      }
      await nextTick()
      titleInputRef.value?.focus()
    }
  }
)

const editorOptions = {
  fontSize: 13,
  fontFamily: "'SF Mono', 'Fira Code', 'JetBrains Mono', Menlo, Monaco, monospace",
  lineNumbers: 'on' as const,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  automaticLayout: true,
  tabSize: 4,
  insertSpaces: true,
  wordWrap: 'on' as const,
  padding: { top: 8, bottom: 8 },
  renderLineHighlight: 'line' as const,
  cursorBlinking: 'smooth' as const,
  smoothScrolling: true,
  bracketPairColorization: { enabled: true },
  inlayHints: { enabled: 'off' as const },
  scrollbar: {
    vertical: 'auto' as const,
    horizontal: 'auto' as const,
    verticalScrollbarSize: 8,
    horizontalScrollbarSize: 8
  }
}

function handleSave() {
  if (!title.value?.trim() || !code.value?.trim()) {
    return
  }

  emit('save', {
    title: title.value.trim(),
    code: code.value,
    folderId: folderId.value
  })
}
</script>

<template>
  <Modal :show="show" :title="snippet?.id ? 'Edit Snippet' : 'New Snippet'" @close="emit('close')">
    <div class="space-y-4">
      <!-- Title -->
      <div>
        <label class="block text-xs font-medium theme-text-secondary mb-1.5">Title</label>
        <input
          ref="titleInputRef"
          v-model="title"
          type="text"
          placeholder="My snippet"
          class="w-full px-3 py-2 text-sm theme-bg-primary border theme-border rounded-md theme-text-primary placeholder:theme-text-muted focus:outline-none focus:border-[var(--accent-color)] transition-colors"
        />
      </div>

      <!-- Code Editor -->
      <div>
        <label class="block text-xs font-medium theme-text-secondary mb-1.5">Code</label>
        <div class="h-72 border theme-border rounded-md overflow-hidden">
          <VueMonacoEditor
            v-model:value="code"
            language="php"
            theme="tinker-dark"
            :options="editorOptions"
          />
        </div>
      </div>

      <!-- Folder Selector -->
      <div>
        <label class="block text-xs font-medium theme-text-secondary mb-1.5">Folder</label>
        <div class="relative">
          <FolderClosed
            class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-amber-500 pointer-events-none"
          />
          <select
            v-model="folderId"
            class="w-full pl-9 pr-3 py-2 text-sm theme-bg-primary border theme-border rounded-md theme-text-primary focus:outline-none focus:border-[var(--accent-color)] transition-colors appearance-none cursor-pointer"
          >
            <option :value="null">No folder (root level)</option>
            <option v-for="folder in folders" :key="folder.id" :value="folder.id">
              {{ folder.name }}
            </option>
          </select>
          <div class="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none">
            <svg
              class="w-4 h-4 theme-text-muted"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <button
          class="px-4 py-1.5 text-sm rounded-md theme-bg-tertiary theme-text-secondary hover:theme-bg-hover transition-colors"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          class="px-4 py-1.5 text-sm rounded-md theme-accent-bg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          style="color: var(--accent-text)"
          :disabled="!title?.trim() || !code?.trim()"
          @click="handleSave"
        >
          {{ snippet?.id ? 'Update' : 'Save' }}
        </button>
      </div>
    </template>
  </Modal>
</template>

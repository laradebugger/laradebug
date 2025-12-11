<script setup lang="ts">
import { ref, watch } from 'vue'
import { VueMonacoEditor } from '@guolao/vue-monaco-editor'
import Modal from '../UI/Modal.vue'
import TagInput from '../UI/TagInput.vue'
import { useSnippets } from '../../composables/useSnippets'

const props = defineProps<{
  show: boolean
  snippet?: {
    id?: number
    title: string
    code: string
    tags: string[]
  }
}>()

const emit = defineEmits<{
  close: []
  save: [data: { title: string; code: string; tags: string[] }]
}>()

const { tags: existingTags } = useSnippets()

const title = ref('')
const code = ref('')
const tags = ref<string[]>([])

// Reset form when modal opens
watch(() => props.show, (show) => {
  if (show) {
    if (props.snippet) {
      title.value = props.snippet.title
      code.value = props.snippet.code
      tags.value = [...props.snippet.tags]
    } else {
      title.value = ''
      code.value = ''
      tags.value = []
    }
  }
})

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

  // Create plain object to avoid Vue proxy serialization issues
  emit('save', {
    title: title.value.trim(),
    code: code.value,
    tags: [...tags.value] // Spread to create plain array
  })
}
</script>

<template>
  <Modal :show="show" :title="snippet?.id ? 'Edit Snippet' : 'New Snippet'" @close="emit('close')">
    <div class="space-y-4">
      <!-- Title -->
      <div>
        <label class="block text-xs font-medium text-zinc-400 mb-1.5">Title</label>
        <input
          v-model="title"
          type="text"
          placeholder="My snippet"
          class="w-full px-3 py-2 text-sm bg-zinc-950 border border-zinc-700 rounded-md text-zinc-200 placeholder-zinc-500 focus:outline-none focus:border-amber-400 transition-colors"
        />
      </div>

      <!-- Code Editor -->
      <div>
        <label class="block text-xs font-medium text-zinc-400 mb-1.5">Code</label>
        <div class="h-72 border border-zinc-700 rounded-md overflow-hidden">
          <VueMonacoEditor
            v-model:value="code"
            language="php"
            theme="tinker-dark"
            :options="editorOptions"
          />
        </div>
      </div>

      <!-- Tags -->
      <div>
        <label class="block text-xs font-medium text-zinc-400 mb-1.5">Tags</label>
        <TagInput
          v-model="tags"
          placeholder="Add tags..."
          :suggestions="existingTags"
        />
        <p class="mt-1.5 text-[10px] text-zinc-500">Press Enter or comma to add a tag</p>
      </div>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <button
          class="px-4 py-1.5 text-sm rounded-md bg-zinc-800 text-zinc-300 hover:bg-zinc-700 transition-colors"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          class="px-4 py-1.5 text-sm rounded-md bg-amber-400 text-zinc-900 hover:bg-amber-300 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          @click="handleSave"
        >
          {{ snippet?.id ? 'Update' : 'Save' }}
        </button>
      </div>
    </template>
  </Modal>
</template>

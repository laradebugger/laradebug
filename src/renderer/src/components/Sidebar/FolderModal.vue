<script setup lang="ts">
import { ref, watch } from 'vue'
import type { SnippetFolder } from '../../types'
import Modal from '../UI/Modal.vue'

const props = defineProps<{
  show: boolean
  folder?: SnippetFolder
}>()

const emit = defineEmits<{
  close: []
  save: [name: string]
}>()

const name = ref('')

// Reset form when modal opens
watch(
  () => props.show,
  (show) => {
    if (show) {
      name.value = props.folder?.name ?? ''
    }
  }
)

function handleSave(): void {
  const trimmedName = name.value.trim()
  if (!trimmedName) return

  emit('save', trimmedName)
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter') {
    event.preventDefault()
    handleSave()
  }
}
</script>

<template>
  <Modal :show="show" :title="folder ? 'Rename Folder' : 'New Folder'" @close="emit('close')">
    <div class="space-y-4">
      <div>
        <label class="block text-xs font-medium theme-text-secondary mb-1.5">Folder Name</label>
        <input
          v-model="name"
          type="text"
          placeholder="My Folder"
          class="w-full px-3 py-2 text-sm theme-bg-primary border theme-border rounded-md theme-text-primary placeholder:theme-text-muted focus:outline-none focus:border-[var(--accent-color)]"
          @keydown="handleKeydown"
          autofocus
        />
      </div>
    </div>

    <template #footer>
      <div class="flex justify-end gap-2">
        <button
          class="px-3 py-1.5 text-xs rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover transition-colors"
          @click="emit('close')"
        >
          Cancel
        </button>
        <button
          class="px-3 py-1.5 text-xs rounded theme-accent-bg transition-colors disabled:opacity-50"
          style="color: var(--accent-text)"
          :disabled="!name.trim()"
          @click="handleSave"
        >
          {{ folder ? 'Rename' : 'Create' }}
        </button>
      </div>
    </template>
  </Modal>
</template>

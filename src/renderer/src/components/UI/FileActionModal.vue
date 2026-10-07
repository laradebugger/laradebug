<script setup lang="ts">
import { ref, watch, computed } from 'vue'
import { AlertTriangle, FilePlus, FolderPlus } from 'lucide-vue-next'
import BaseModal from './BaseModal.vue'

export type FileActionType = 'delete' | 'newFile' | 'newFolder'

export interface FileActionModalProps {
  show: boolean
  type: FileActionType
  targetName?: string
  isDirectory?: boolean
}

const props = defineProps<FileActionModalProps>()

const emit = defineEmits<{
  close: []
  confirm: [value?: string]
}>()

const inputValue = ref('')

const title = computed(() =>
  props.type === 'delete' ? 'Move to Trash' : props.type === 'newFile' ? 'New file' : 'New folder'
)

// Reset when the dialog opens; BaseModal focuses the input (or Cancel for a delete)
watch(
  () => props.show,
  (show) => {
    if (show) inputValue.value = ''
  }
)

function handleConfirm() {
  if (props.type === 'newFile' || props.type === 'newFolder') {
    if (!inputValue.value.trim()) return
    emit('confirm', inputValue.value.trim())
  } else {
    emit('confirm')
  }
}
</script>

<template>
  <BaseModal
    :open="show"
    :title="title"
    size="sm"
    :initial-focus="type === 'delete' ? '[data-test=\'cancel\']' : 'input'"
    @close="emit('close')"
    @confirm="type === 'delete' ? undefined : handleConfirm()"
  >
    <div class="p-4">
      <!-- Delete confirmation -->
      <div v-if="type === 'delete'" class="flex items-start gap-3">
        <AlertTriangle class="mt-0.5 h-4 w-4 flex-none text-[var(--error-color)]" />
        <div class="min-w-0 flex-1">
          <p class="text-sm theme-text-primary mb-2">
            Move this {{ isDirectory ? 'folder' : 'file' }} to the Trash?
          </p>
          <p
            class="text-sm font-medium theme-text-primary bg-[var(--error-color)]/10 px-3 py-2 rounded border border-[var(--error-color)]/20 break-all"
          >
            {{ targetName }}
          </p>
          <p v-if="isDirectory" class="text-xs text-[var(--error-color)] mt-2">
            Everything inside the folder goes to the Trash with it.
          </p>
        </div>
      </div>

      <!-- New file/folder input -->
      <div v-else class="flex items-start gap-3">
        <FilePlus v-if="type === 'newFile'" class="mt-0.5 h-4 w-4 flex-none theme-text-muted" />
        <FolderPlus v-else class="mt-0.5 h-4 w-4 flex-none theme-text-muted" />
        <div class="min-w-0 flex-1">
          <label class="block text-sm theme-text-muted mb-2">
            {{ type === 'newFile' ? 'File name' : 'Folder name' }}
          </label>
          <input
            v-model="inputValue"
            type="text"
            class="w-full px-3 py-2 text-sm rounded theme-bg-primary theme-border border focus:outline-none focus:border-[var(--accent-color)] theme-text-primary"
            :placeholder="type === 'newFile' ? 'example.php' : 'folder-name'"
            @keydown.enter.prevent="handleConfirm"
          />
        </div>
      </div>
    </div>
    <template #footer>
      <button
        data-test="cancel"
        class="px-3 py-1 text-xs rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover transition-colors"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        class="px-3 py-1 text-xs rounded font-medium transition-colors"
        :class="
          type === 'delete'
            ? 'border theme-err-line theme-err hover:theme-err-soft'
            : 'theme-accent-bg'
        "
        :style="type === 'delete' ? {} : { color: 'var(--accent-text)' }"
        @click="handleConfirm"
      >
        {{ type === 'delete' ? 'Move to Trash' : 'Create' }}
      </button>
    </template>
  </BaseModal>
</template>

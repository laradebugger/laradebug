<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { X, AlertTriangle, FilePlus, FolderPlus } from 'lucide-vue-next'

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
const inputRef = ref<HTMLInputElement | null>(null)

// Reset and focus input when modal opens
watch(
  () => props.show,
  async (show) => {
    if (show) {
      inputValue.value = ''
      if (props.type === 'newFile' || props.type === 'newFolder') {
        await nextTick()
        inputRef.value?.focus()
      }
    }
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

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter') {
    handleConfirm()
  } else if (event.key === 'Escape') {
    emit('close')
  }
}

function handleBackdropClick(event: MouseEvent) {
  if (event.target === event.currentTarget) {
    emit('close')
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="show"
      class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm"
      @click="handleBackdropClick"
      @keydown="handleKeydown"
    >
      <div class="w-[400px] rounded-lg shadow-2xl theme-bg-primary border theme-border" @click.stop>
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
          <div class="flex items-center gap-2">
            <AlertTriangle v-if="type === 'delete'" class="w-4 h-4 text-red-400" />
            <FilePlus v-else-if="type === 'newFile'" class="w-4 h-4 text-blue-400" />
            <FolderPlus v-else class="w-4 h-4 text-yellow-400" />
            <span class="text-sm font-medium theme-text-primary">
              {{
                type === 'delete'
                  ? 'Confirm Delete'
                  : type === 'newFile'
                    ? 'New File'
                    : 'New Folder'
              }}
            </span>
          </div>
          <button @click="emit('close')" class="p-1 rounded hover:theme-bg-hover transition-colors">
            <X class="w-4 h-4 theme-text-muted" />
          </button>
        </div>

        <!-- Content -->
        <div class="p-4">
          <!-- Delete confirmation -->
          <template v-if="type === 'delete'">
            <p class="text-sm theme-text-primary mb-2">
              Are you sure you want to delete this {{ isDirectory ? 'folder' : 'file' }}?
            </p>
            <p
              class="text-sm font-medium theme-text-primary bg-red-500/10 px-3 py-2 rounded border border-red-500/20"
            >
              {{ targetName }}
            </p>
            <p v-if="isDirectory" class="text-xs text-red-400 mt-2">
              This will delete all contents inside the folder.
            </p>
          </template>

          <!-- New file/folder input -->
          <template v-else>
            <label class="block text-sm theme-text-muted mb-2">
              {{ type === 'newFile' ? 'File name' : 'Folder name' }}
            </label>
            <input
              ref="inputRef"
              v-model="inputValue"
              type="text"
              class="w-full px-3 py-2 text-sm rounded theme-bg-secondary theme-border border focus:outline-none focus:border-purple-500 theme-text-primary"
              :placeholder="type === 'newFile' ? 'example.php' : 'folder-name'"
            />
          </template>
        </div>

        <!-- Footer -->
        <div class="flex justify-end gap-2 px-4 py-3 border-t theme-border">
          <button
            @click="emit('close')"
            class="px-3 py-1.5 text-sm rounded theme-bg-secondary hover:theme-bg-hover theme-text-primary transition-colors"
          >
            Cancel
          </button>
          <button
            @click="handleConfirm"
            :class="[
              'px-3 py-1.5 text-sm rounded font-medium transition-colors',
              type === 'delete'
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : 'bg-purple-500 hover:bg-purple-600 text-white'
            ]"
          >
            {{ type === 'delete' ? 'Delete' : 'Create' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

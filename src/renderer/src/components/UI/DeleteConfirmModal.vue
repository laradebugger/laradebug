<script setup lang="ts">
import { X, AlertTriangle } from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
  title: string
  message: string
  itemName: string
  warning?: string
}>()

const emit = defineEmits<{
  close: []
  confirm: []
}>()

function handleBackdropClick(event: MouseEvent) {
  if (event.target === event.currentTarget) {
    emit('close')
  }
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    emit('close')
  } else if (event.key === 'Enter') {
    emit('confirm')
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
      <div
        class="w-[400px] rounded-lg shadow-2xl theme-bg-primary border theme-border"
        @click.stop
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
          <div class="flex items-center gap-2">
            <AlertTriangle class="w-4 h-4 text-red-400" />
            <span class="text-sm font-medium theme-text-primary">{{ title }}</span>
          </div>
          <button
            @click="emit('close')"
            class="p-1 rounded hover:theme-bg-hover transition-colors"
          >
            <X class="w-4 h-4 theme-text-muted" />
          </button>
        </div>

        <!-- Content -->
        <div class="p-4">
          <p class="text-sm theme-text-primary mb-2">{{ message }}</p>
          <p class="text-sm font-medium theme-text-primary bg-red-500/10 px-3 py-2 rounded border border-red-500/20">
            {{ itemName }}
          </p>
          <p v-if="warning" class="text-xs text-red-400 mt-2">
            {{ warning }}
          </p>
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
            @click="emit('confirm')"
            class="px-3 py-1.5 text-sm rounded font-medium bg-red-500 hover:bg-red-600 text-white transition-colors"
          >
            Delete
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

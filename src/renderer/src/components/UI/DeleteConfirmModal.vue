<script setup lang="ts">
import { AlertTriangle } from 'lucide-vue-next'
import BaseModal from './BaseModal.vue'

defineProps<{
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
</script>

<template>
  <BaseModal
    :open="show"
    :title="title"
    size="sm"
    initial-focus="[data-test='cancel']"
    @close="emit('close')"
    @confirm="emit('confirm')"
  >
    <div class="p-4">
      <div class="flex items-start gap-3">
        <AlertTriangle class="mt-0.5 h-4 w-4 flex-none text-[var(--error-color)]" />
        <div class="min-w-0 flex-1">
          <p class="text-sm theme-text-primary mb-2">{{ message }}</p>
          <p
            class="text-sm font-medium theme-text-primary bg-[var(--error-color)]/10 px-3 py-2 rounded border border-[var(--error-color)]/20 break-all"
          >
            {{ itemName }}
          </p>
          <p v-if="warning" class="text-xs text-[var(--error-color)] mt-2">
            {{ warning }}
          </p>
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
        class="px-3 py-1 text-xs rounded font-medium bg-[var(--error-color)] text-white transition-colors"
        @click="emit('confirm')"
      >
        Delete
      </button>
    </template>
  </BaseModal>
</template>

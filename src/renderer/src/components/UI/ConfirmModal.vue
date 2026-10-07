<script setup lang="ts">
import { AlertTriangle } from 'lucide-vue-next'
import { useConfirm } from '../../composables/useConfirm'
import BaseModal from './BaseModal.vue'

// Mounted once in MainLayout; shows whatever useConfirm().ask() is waiting on.
// Focus lands on Cancel and ⌘↵ is deliberately not wired: a reflex never discards anything.
const { current, answer } = useConfirm()
</script>

<template>
  <BaseModal
    :open="current !== null"
    :title="current?.title ?? ''"
    size="sm"
    initial-focus="[data-test='cancel']"
    @close="answer(false)"
  >
    <div class="flex items-start gap-3 p-4">
      <AlertTriangle
        class="mt-0.5 h-4 w-4 flex-none"
        :class="current?.destructive ? 'text-[var(--error-color)]' : 'text-[var(--warning-color)]'"
      />
      <p class="text-sm theme-text-primary">{{ current?.message }}</p>
    </div>
    <template #footer>
      <button
        data-test="cancel"
        class="px-3 py-1 text-xs rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover transition-colors"
        @click="answer(false)"
      >
        {{ current?.cancelLabel ?? 'Cancel' }}
      </button>
      <button
        data-test="confirm"
        class="px-3 py-1 text-xs rounded font-medium transition-colors"
        :class="
          current?.destructive
            ? 'border theme-err-line theme-err hover:theme-err-soft'
            : 'theme-accent-bg'
        "
        :style="current?.destructive ? {} : { color: 'var(--accent-text)' }"
        @click="answer(true)"
      >
        {{ current?.confirmLabel ?? 'OK' }}
      </button>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { ref, watch, nextTick, onUnmounted } from 'vue'
import { X, AlertTriangle } from 'lucide-vue-next'
import { useConfirm } from '../../composables/useConfirm'

// Mounted once in MainLayout; shows whatever useConfirm().ask() is waiting on
const { current, answer } = useConfirm()

const dialogRef = ref<HTMLDivElement | null>(null)
const cancelRef = ref<HTMLButtonElement | null>(null)

// Keys are handled at window level (capture) so they reach the dialog even when
// something else, such as Monaco, still holds focus
function handleKeydown(event: KeyboardEvent) {
  if (!current.value || !dialogRef.value) return

  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    answer(false)
    return
  }

  if (event.key === 'Tab') {
    const focusable = Array.from(dialogRef.value.querySelectorAll<HTMLElement>('button'))
    if (focusable.length === 0) return
    const index = focusable.indexOf(document.activeElement as HTMLElement)
    const next =
      index === -1
        ? (cancelRef.value ?? focusable[0])
        : event.shiftKey
          ? focusable[(index - 1 + focusable.length) % focusable.length]
          : focusable[(index + 1) % focusable.length]
    event.preventDefault()
    event.stopPropagation()
    next.focus()
    return
  }

  // Enter only acts on a button inside the dialog; elsewhere it must not discard anything
  if (event.key === 'Enter' && !dialogRef.value.contains(document.activeElement)) {
    event.preventDefault()
    event.stopPropagation()
  }
}

// Focus lands on Cancel so a reflex Enter never discards anything
watch(current, async (pending) => {
  if (pending) {
    window.addEventListener('keydown', handleKeydown, true)
    await nextTick()
    cancelRef.value?.focus()
  } else {
    window.removeEventListener('keydown', handleKeydown, true)
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown, true)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="current"
      class="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm"
      @click.self="answer(false)"
    >
      <div
        ref="dialogRef"
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-modal-title"
        class="w-[400px] rounded-lg shadow-2xl theme-bg-primary border theme-border"
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
          <div class="flex items-center gap-2">
            <AlertTriangle
              class="w-4 h-4"
              :class="current.destructive ? 'text-red-400' : 'text-amber-400'"
            />
            <span id="confirm-modal-title" class="text-sm font-medium theme-text-primary">
              {{ current.title }}
            </span>
          </div>
          <button
            class="p-1 rounded hover:theme-bg-hover transition-colors"
            title="Cancel"
            @click="answer(false)"
          >
            <X class="w-4 h-4 theme-text-muted" />
          </button>
        </div>

        <!-- Content -->
        <div class="p-4">
          <p class="text-sm theme-text-primary">{{ current.message }}</p>
        </div>

        <!-- Footer -->
        <div class="flex justify-end gap-2 px-4 py-3 border-t theme-border">
          <button
            ref="cancelRef"
            class="px-3 py-1.5 text-sm rounded theme-bg-secondary hover:theme-bg-hover theme-text-primary transition-colors"
            @click="answer(false)"
          >
            {{ current.cancelLabel ?? 'Cancel' }}
          </button>
          <button
            class="px-3 py-1.5 text-sm rounded font-medium transition-colors"
            :class="current.destructive ? 'bg-red-500 hover:bg-red-600 text-white' : 'btn-primary'"
            @click="answer(true)"
          >
            {{ current.confirmLabel ?? 'OK' }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

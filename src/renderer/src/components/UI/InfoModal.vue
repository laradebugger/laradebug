<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue'
import { X } from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

interface ShortcutGroup {
  title: string
  shortcuts: { keys: string[]; description: string }[]
}

const shortcutGroups: ShortcutGroup[] = [
  {
    title: 'General',
    shortcuts: [
      { keys: ['⌘', '⇧', 'L'], description: 'Show App (Global)' },
      { keys: ['⌘', ','], description: 'Open Settings' },
      { keys: ['⌘', 'I'], description: 'Keyboard Shortcuts' },
      { keys: ['⌘', 'F'], description: 'Search Files' },
      { keys: ['⌘', 'O'], description: 'Open Project' }
    ]
  },
  {
    title: 'Code Execution',
    shortcuts: [
      { keys: ['⌘', 'Enter'], description: 'Run Code' },
      { keys: ['⌘', 'R'], description: 'Run Code (alternative)' },
      { keys: ['⌘', 'K'], description: 'Clear Output' },
      { keys: ['⌘', '⇧', 'K'], description: 'Clear All Panels' }
    ]
  },
  {
    title: 'Navigation',
    shortcuts: [
      { keys: ['⌘', 'B'], description: 'Toggle Sidebar' },
      { keys: ['⌘', 'E'], description: 'Focus Editor' },
      { keys: ['⌘', 'T'], description: 'Focus Tinker Output' },
      { keys: ['⌘', '⇧', 'A'], description: 'Auto Layout Panels' },
      { keys: ['⌘', 'W'], description: 'Close Tab' },
      { keys: ['Ctrl', 'Tab'], description: 'Next Tab' },
      { keys: ['Ctrl', '⇧', 'Tab'], description: 'Previous Tab' }
    ]
  },
  {
    title: 'Editor',
    shortcuts: [
      { keys: ['⌘', 'S'], description: 'Save File / Save Snippet' },
      { keys: ['⌘', '⇧', 'S'], description: 'Search Snippets' },
      { keys: ['⌘', 'Z'], description: 'Undo' },
      { keys: ['⌘', '⇧', 'Z'], description: 'Redo' },
      { keys: ['⌘', '/'], description: 'Toggle Line Comment' }
    ]
  },
  {
    title: 'Detail Modal',
    shortcuts: [
      { keys: ['⌘', 'F'], description: 'Focus Search' },
      { keys: ['Enter'], description: 'Next Match' },
      { keys: ['⇧', 'Enter'], description: 'Previous Match' }
    ]
  }
]

const appVersion = ref('')

onMounted(async () => {
  try {
    const info = await window.electronAPI.getAppInfo()
    appVersion.value = info.version
  } catch (e) {
    console.error('[InfoModal] Failed to load app version:', e)
  }
})

function handleBackdropClick(e: MouseEvent) {
  if (e.target === e.currentTarget) {
    emit('close')
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close')
  }
}

// Add/remove keyboard listener when modal opens/closes
watch(
  () => props.show,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown)
    } else {
      window.removeEventListener('keydown', handleKeydown)
    }
  }
)

onUnmounted(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-2xl overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-5 py-4 border-b theme-border">
            <div>
              <h2 class="text-lg font-semibold theme-text-primary">Laradebug</h2>
              <p class="text-xs theme-text-muted mt-0.5">Version {{ appVersion }}</p>
            </div>
            <button
              class="p-1.5 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="px-5 pt-4 pb-6 max-h-[60vh] overflow-auto">
            <!-- Keyboard Shortcuts - 2 columns -->
            <h3 class="text-sm font-semibold theme-text-primary mb-3">Keyboard Shortcuts</h3>

            <div class="grid grid-cols-2 gap-4">
              <div v-for="group in shortcutGroups" :key="group.title">
                <h4 class="text-xs font-medium theme-text-muted uppercase tracking-wider mb-2">
                  {{ group.title }}
                </h4>
                <div class="space-y-1.5">
                  <div
                    v-for="shortcut in group.shortcuts"
                    :key="shortcut.description"
                    class="flex items-center justify-between py-1.5 px-2 rounded theme-bg-primary"
                  >
                    <span class="text-sm theme-text-secondary">{{ shortcut.description }}</span>
                    <div class="flex items-center gap-1">
                      <kbd
                        v-for="(key, index) in shortcut.keys"
                        :key="index"
                        class="min-w-[24px] h-6 px-1.5 flex items-center justify-center text-xs font-medium theme-bg-tertiary theme-text-primary border theme-border rounded"
                      >
                        {{ key }}
                      </kbd>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-5 py-3 border-t theme-border theme-bg-primary">
            <p class="text-xs theme-text-muted text-center">
              Press <kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">Esc</kbd> to close
            </p>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.15s ease;
}

.modal-enter-active > div,
.modal-leave-active > div {
  transition: transform 0.15s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from > div,
.modal-leave-to > div {
  transform: translateY(-10px);
}
</style>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import BaseModal from './BaseModal.vue'

defineProps<{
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
      { keys: ['⌘', 'K'], description: 'Command Palette' },
      { keys: ['⌘', 'I'], description: 'Keyboard Shortcuts' },
      { keys: ['⌘', '⇧', 'F'], description: 'Search Files' },
      { keys: ['⌘', 'P'], description: 'Switch Project' },
      { keys: ['⌘', 'O'], description: 'Open Project' }
    ]
  },
  {
    title: 'Code Execution',
    shortcuts: [
      { keys: ['⌘', 'Enter'], description: 'Run Code' },
      { keys: ['⌘', 'R'], description: 'Run Code (alternative)' },
      { keys: ['⌃', 'L'], description: 'Clear Output' },
      { keys: ['⌃', '⇧', 'L'], description: 'Clear All Panels' }
    ]
  },
  {
    title: 'Navigation',
    shortcuts: [
      { keys: ['⌘', 'B'], description: 'Toggle Sidebar' },
      { keys: ['⌘', 'E'], description: 'Focus Editor' },
      { keys: ['⌘', '⇧', 'O'], description: 'Focus Output' },
      { keys: ['⌘', 'J'], description: 'Toggle Assistant' },
      { keys: ['⌘', '⇧', 'D'], description: 'Toggle Database Drawer' },
      { keys: ['⌘', 'T'], description: 'Find Table' },
      { keys: ['⌘', '⇧', 'T'], description: 'New SQL Tab' },
      { keys: ['⌘', '⇧', 'A'], description: 'Auto Layout Panels' },
      { keys: ['⌘', 'W'], description: 'Close Tab' },
      { keys: ['Ctrl', 'Tab'], description: 'Next Tab' },
      { keys: ['Ctrl', '⇧', 'Tab'], description: 'Previous Tab' }
    ]
  },
  {
    title: 'Editor',
    shortcuts: [
      { keys: ['⌘', 'S'], description: 'Save File' },
      { keys: ['⌘', '⇧', 'S'], description: 'Search Snippets' },
      { keys: ['⌥', '⌘', 'F'], description: 'Make the Selection a Snippet Field' },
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

</script>

<template>
  <BaseModal :open="show" title="Keyboard shortcuts" size="md" @close="emit('close')">
    <template #header>
      <span class="text-[11px] theme-text-muted">Laradebug {{ appVersion }}</span>
    </template>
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

    <template #footer>
      <p class="flex-1 text-xs theme-text-muted text-center">
        Press <kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary">Esc</kbd> to close
      </p>
    </template>
  </BaseModal>
</template>

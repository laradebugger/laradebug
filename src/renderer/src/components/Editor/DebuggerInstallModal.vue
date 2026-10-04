<script setup lang="ts">
import { Copy, Check } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { ref } from 'vue'
import { useDebuggerStore } from '../../stores/debuggerStore'

const debuggerStore = useDebuggerStore()
const copiedSpatieRay = ref(false)
const copiedLaradumps = ref(false)

const spatieRayCommand = 'composer require spatie/laravel-ray --dev'
const laradumpsCommand = 'composer require laradumps/laradumps --dev'

async function copySpatieRayCommand() {
  await navigator.clipboard.writeText(spatieRayCommand)
  copiedSpatieRay.value = true
  setTimeout(() => {
    copiedSpatieRay.value = false
  }, 2000)
}

async function copyLaradumpsCommand() {
  await navigator.clipboard.writeText(laradumpsCommand)
  copiedLaradumps.value = true
  setTimeout(() => {
    copiedLaradumps.value = false
  }, 2000)
}
</script>

<template>
  <BaseModal
    :open="debuggerStore.showInstallModal"
    title="Debug packages not installed"
    size="md"
    @close="debuggerStore.closeInstallModal()"
  >
          <!-- Content -->
          <div class="p-4 space-y-4">
            <p class="text-sm theme-text-secondary">
              To use debugging features in this project, install one of the following packages:
            </p>

            <!-- Spatie Ray Install Command -->
            <div class="space-y-2">
              <label class="text-xs font-medium theme-text-muted uppercase tracking-wider">
                Option 1: Spatie Ray
              </label>
              <div class="flex items-center gap-2">
                <code
                  class="flex-1 px-3 py-2 theme-bg-tertiary rounded font-mono text-sm text-emerald-400 border theme-border"
                >
                  {{ spatieRayCommand }}
                </code>
                <button
                  class="px-3 py-2 flex items-center gap-1.5 rounded theme-bg-tertiary border theme-border theme-text-secondary hover:theme-text-primary hover:theme-bg-hover transition-colors"
                  @click="copySpatieRayCommand"
                  :title="copiedSpatieRay ? 'Copied!' : 'Copy command'"
                >
                  <Check v-if="copiedSpatieRay" class="w-4 h-4 text-emerald-400" />
                  <Copy v-else class="w-4 h-4" />
                </button>
              </div>
            </div>

            <!-- Laradumps Install Command -->
            <div class="space-y-2">
              <label class="text-xs font-medium theme-text-muted uppercase tracking-wider">
                Option 2: LaraDumps (Free)
              </label>
              <div class="flex items-center gap-2">
                <code
                  class="flex-1 px-3 py-2 theme-bg-tertiary rounded font-mono text-sm text-emerald-400 border theme-border"
                >
                  {{ laradumpsCommand }}
                </code>
                <button
                  class="px-3 py-2 flex items-center gap-1.5 rounded theme-bg-tertiary border theme-border theme-text-secondary hover:theme-text-primary hover:theme-bg-hover transition-colors"
                  @click="copyLaradumpsCommand"
                  :title="copiedLaradumps ? 'Copied!' : 'Copy command'"
                >
                  <Check v-if="copiedLaradumps" class="w-4 h-4 text-emerald-400" />
                  <Copy v-else class="w-4 h-4" />
                </button>
              </div>
            </div>

            <div class="pt-2 border-t theme-border">
              <p class="text-xs theme-text-muted">
                After installation, calls like <code class="text-amber-400">ray($data)</code> or
                <code class="text-amber-400">ds($data)</code> will automatically appear in the
                Debugger panel.
              </p>
            </div>
          </div>

    <template #footer>
      <button
        class="px-3 py-1 text-xs rounded font-medium theme-accent-bg transition-colors"
        style="color: var(--accent-text)"
        @click="debuggerStore.closeInstallModal()"
      >
        Got it
      </button>
    </template>
  </BaseModal>
</template>

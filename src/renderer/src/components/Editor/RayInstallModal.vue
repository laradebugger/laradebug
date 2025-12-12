<script setup lang="ts">
import { X, Copy, Check, Terminal } from 'lucide-vue-next'
import { ref } from 'vue'
import { useRayStore } from '../../stores/rayStore'

const rayStore = useRayStore()
const copiedRay = ref(false)
const copiedLaradumps = ref(false)

const rayCommand = 'composer require spatie/laravel-ray --dev'
const laradumpsCommand = 'composer require laradumps/laradumps --dev'

async function copyRayCommand() {
  await navigator.clipboard.writeText(rayCommand)
  copiedRay.value = true
  setTimeout(() => {
    copiedRay.value = false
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
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="rayStore.showInstallModal"
        class="fixed inset-0 z-50 flex items-center justify-center"
      >
        <!-- Backdrop -->
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-sm"
          @click="rayStore.closeInstallModal"
        ></div>

        <!-- Modal -->
        <div class="relative w-full max-w-lg m-4 theme-bg-secondary rounded-lg shadow-xl border theme-border">
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <div class="flex items-center gap-2">
              <Terminal class="w-4 h-4 text-amber-400" />
              <h2 class="text-sm font-semibold theme-text-primary">Ray / LaraDumps Not Installed</h2>
            </div>
            <button
              class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click="rayStore.closeInstallModal"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="p-4 space-y-4">
            <p class="text-sm theme-text-secondary">
              To use Ray debugging in this project, install one of the following packages:
            </p>

            <!-- Ray Install Command -->
            <div class="space-y-2">
              <label class="text-xs font-medium theme-text-muted uppercase tracking-wider">
                Option 1: Spatie Ray
              </label>
              <div class="flex items-center gap-2">
                <code class="flex-1 px-3 py-2 theme-bg-tertiary rounded font-mono text-sm text-emerald-400 border theme-border">
                  {{ rayCommand }}
                </code>
                <button
                  class="px-3 py-2 flex items-center gap-1.5 rounded theme-bg-tertiary border theme-border theme-text-secondary hover:theme-text-primary hover:theme-bg-hover transition-colors"
                  @click="copyRayCommand"
                  :title="copiedRay ? 'Copied!' : 'Copy command'"
                >
                  <Check v-if="copiedRay" class="w-4 h-4 text-emerald-400" />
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
                <code class="flex-1 px-3 py-2 theme-bg-tertiary rounded font-mono text-sm text-emerald-400 border theme-border">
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
                After installation, calls like <code class="text-amber-400">ray($data)</code> or <code class="text-amber-400">ds($data)</code> will automatically appear in the Ray panel.
              </p>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex justify-end px-4 py-3 border-t theme-border">
            <button
              class="px-4 py-1.5 text-sm font-medium rounded bg-amber-500 text-black hover:bg-amber-400 transition-colors"
              @click="rayStore.closeInstallModal"
            >
              Got it
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: all 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95);
}
</style>

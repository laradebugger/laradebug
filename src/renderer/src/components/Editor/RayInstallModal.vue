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
        <div class="relative w-full max-w-lg m-4 bg-zinc-900 rounded-lg shadow-xl border border-zinc-700">
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b border-zinc-700">
            <div class="flex items-center gap-2">
              <Terminal class="w-4 h-4 text-amber-400" />
              <h2 class="text-sm font-semibold text-zinc-200">Ray / LaraDumps Not Installed</h2>
            </div>
            <button
              class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
              @click="rayStore.closeInstallModal"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="p-4 space-y-4">
            <p class="text-sm text-zinc-400">
              To use Ray debugging in this project, install one of the following packages:
            </p>

            <!-- Ray Install Command -->
            <div class="space-y-2">
              <label class="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                Option 1: Spatie Ray
              </label>
              <div class="flex items-center gap-2">
                <code class="flex-1 px-3 py-2 bg-zinc-800 rounded font-mono text-sm text-emerald-400 border border-zinc-700">
                  {{ rayCommand }}
                </code>
                <button
                  class="px-3 py-2 flex items-center gap-1.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-700 transition-colors"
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
              <label class="text-xs font-medium text-zinc-500 uppercase tracking-wider">
                Option 2: LaraDumps (Free)
              </label>
              <div class="flex items-center gap-2">
                <code class="flex-1 px-3 py-2 bg-zinc-800 rounded font-mono text-sm text-emerald-400 border border-zinc-700">
                  {{ laradumpsCommand }}
                </code>
                <button
                  class="px-3 py-2 flex items-center gap-1.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-400 hover:text-zinc-200 hover:bg-zinc-700 transition-colors"
                  @click="copyLaradumpsCommand"
                  :title="copiedLaradumps ? 'Copied!' : 'Copy command'"
                >
                  <Check v-if="copiedLaradumps" class="w-4 h-4 text-emerald-400" />
                  <Copy v-else class="w-4 h-4" />
                </button>
              </div>
            </div>

            <div class="pt-2 border-t border-zinc-800">
              <p class="text-xs text-zinc-500">
                After installation, calls like <code class="text-amber-400">ray($data)</code> or <code class="text-amber-400">ds($data)</code> will automatically appear in the Ray panel.
              </p>
            </div>
          </div>

          <!-- Footer -->
          <div class="flex justify-end px-4 py-3 border-t border-zinc-700">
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

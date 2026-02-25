<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed } from 'vue'
import { X, Download, RotateCcw, Sparkles, Loader2 } from 'lucide-vue-next'
import type { UpdateStatus } from '../../../../preload/index'

const show = ref(false)
const updateStatus = ref<UpdateStatus>({ state: 'idle' })
const appVersion = ref('')

// Computed for display
const newVersion = computed(() => updateStatus.value.info?.version || 'Unknown')
const downloadProgress = computed(() => updateStatus.value.progress?.percent || 0)

const isDownloading = computed(() => updateStatus.value.state === 'downloading')
const isDownloaded = computed(() => updateStatus.value.state === 'downloaded')

// Actions
async function downloadUpdate() {
  try {
    await window.electronAPI.updateDownload()
  } catch (error) {
    console.error('Failed to download update:', error)
  }
}

function installUpdate() {
  window.electronAPI.updateInstall()
}

function dismiss() {
  show.value = false
}

// Cleanup function
let cleanupListener: (() => void) | null = null

onMounted(async () => {
  // Get app version
  const info = await window.electronAPI.getAppInfo()
  appVersion.value = info.version

  // Listen for update status changes
  cleanupListener = window.electronAPI.onUpdateStatus((status) => {
    updateStatus.value = status

    // Show modal when update is available
    if (status.state === 'available') {
      show.value = true
    }
  })
})

onUnmounted(() => {
  cleanupListener?.()
})
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center"
      >
        <!-- Backdrop -->
        <div
          class="absolute inset-0 bg-black/60 backdrop-blur-sm"
          @click="dismiss"
        ></div>

        <!-- Modal -->
        <div
          class="relative w-full max-w-md m-4 theme-bg-secondary rounded-xl shadow-2xl border theme-border overflow-hidden"
        >
          <!-- Header with gradient -->
          <div class="relative px-6 pt-6 pb-4 bg-gradient-to-br from-amber-500/20 to-orange-500/10">
            <button
              class="absolute top-4 right-4 w-8 h-8 flex items-center justify-center rounded-lg theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click="dismiss"
            >
              <X class="w-5 h-5" />
            </button>

            <div class="flex items-center gap-3">
              <div class="w-12 h-12 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-lg">
                <Sparkles class="w-6 h-6 text-white" />
              </div>
              <div>
                <h2 class="text-lg font-semibold theme-text-primary">Update Available</h2>
                <p class="text-sm theme-text-secondary">A new version of Laradebug is ready</p>
              </div>
            </div>
          </div>

          <!-- Content -->
          <div class="px-6 py-5">
            <!-- Version info -->
            <div class="flex items-center justify-between p-4 rounded-lg theme-bg-tertiary mb-4">
              <div>
                <p class="text-xs theme-text-muted uppercase tracking-wider mb-1">Current</p>
                <p class="text-sm font-mono theme-text-secondary">v{{ appVersion }}</p>
              </div>
              <div class="text-2xl theme-text-muted">→</div>
              <div>
                <p class="text-xs theme-text-muted uppercase tracking-wider mb-1">New</p>
                <p class="text-sm font-mono text-amber-400 font-semibold">v{{ newVersion }}</p>
              </div>
            </div>

            <!-- Download progress -->
            <div v-if="isDownloading" class="mb-4">
              <div v-if="downloadProgress > 0">
                <div class="flex items-center justify-between text-xs theme-text-muted mb-2">
                  <span>Downloading update...</span>
                  <span>{{ Math.round(downloadProgress) }}%</span>
                </div>
                <div class="w-full h-2 theme-bg-tertiary rounded-full overflow-hidden">
                  <div
                    class="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-300"
                    :style="{ width: `${downloadProgress}%` }"
                  ></div>
                </div>
              </div>
              <div v-else class="flex items-center gap-2 text-xs theme-text-muted">
                <Loader2 class="w-4 h-4 animate-spin text-amber-400" />
                <span>Preparing download...</span>
              </div>
            </div>

            <!-- Downloaded message -->
            <div v-if="isDownloaded" class="flex items-center gap-2 p-3 rounded-lg bg-green-500/10 border border-green-500/30 mb-4">
              <RotateCcw class="w-4 h-4 text-green-400" />
              <span class="text-sm text-green-400">Download complete! Ready to install.</span>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-6 py-4 border-t theme-border flex items-center justify-between">
            <button
              @click="dismiss"
              class="px-4 py-2 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded-lg transition-colors"
            >
              Later
            </button>

            <div class="flex items-center gap-2">
              <!-- Download button -->
              <button
                v-if="!isDownloading && !isDownloaded"
                @click="downloadUpdate"
                class="flex items-center gap-2 px-5 py-2 text-sm font-medium bg-gradient-to-r from-amber-400 to-orange-500 text-black rounded-lg hover:from-amber-300 hover:to-orange-400 transition-all shadow-md"
              >
                <Download class="w-4 h-4" />
                Download Now
              </button>

              <!-- Install button -->
              <button
                v-if="isDownloaded"
                @click="installUpdate"
                class="flex items-center gap-2 px-5 py-2 text-sm font-medium bg-green-500 text-white rounded-lg hover:bg-green-400 transition-colors shadow-md"
              >
                <RotateCcw class="w-4 h-4" />
                Restart & Update
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: all 0.3s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95) translateY(10px);
}
</style>

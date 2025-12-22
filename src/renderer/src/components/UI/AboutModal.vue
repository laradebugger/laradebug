<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { X, ExternalLink } from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const appVersion = ref('...')
const electronVersion = ref('...')
const chromeVersion = ref('...')
const nodeVersion = ref('...')

// Fetch app info when modal opens
async function loadAppInfo() {
  try {
    const info = await window.electronAPI.getAppInfo()
    appVersion.value = info.version
    electronVersion.value = info.electronVersion
    chromeVersion.value = info.chromeVersion
    nodeVersion.value = info.nodeVersion
  } catch (e) {
    console.error('Failed to load app info:', e)
  }
}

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

async function openLink(url: string) {
  window.open(url, '_blank')
}

// Add/remove keyboard listener when modal opens/closes and load app info
watch(
  () => props.show,
  (isOpen) => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown)
      loadAppInfo()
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
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-sm overflow-hidden"
        >
          <!-- Header with close button -->
          <div class="flex justify-end px-3 pt-3">
            <button
              class="p-1.5 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- App Info -->
          <div class="px-6 pb-6 text-center">
            <!-- App Icon -->
            <div class="flex justify-center mb-4">
              <div
                class="w-20 h-20 rounded-2xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center shadow-lg"
              >
                <svg
                  class="w-12 h-12 text-white"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                >
                  <path
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    d="M17.25 6.75L22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3l-4.5 16.5"
                  />
                </svg>
              </div>
            </div>

            <!-- App Name & Version -->
            <h1 class="text-xl font-bold theme-text-primary mb-1">Laradebug</h1>
            <p class="text-sm theme-text-muted mb-4">Version {{ appVersion }}</p>

            <!-- Description -->
            <p class="text-xs theme-text-secondary mb-6 leading-relaxed">
              A powerful desktop application for Laravel developers to run Tinker commands with
              enhanced debugging features.
            </p>

            <!-- Tech Info -->
            <div class="grid grid-cols-3 gap-2 mb-6">
              <div class="theme-bg-primary rounded-lg px-2 py-2">
                <p class="text-[10px] theme-text-muted uppercase tracking-wide mb-0.5">Electron</p>
                <p class="text-xs font-medium theme-text-primary">{{ electronVersion }}</p>
              </div>
              <div class="theme-bg-primary rounded-lg px-2 py-2">
                <p class="text-[10px] theme-text-muted uppercase tracking-wide mb-0.5">Chrome</p>
                <p class="text-xs font-medium theme-text-primary">{{ chromeVersion }}</p>
              </div>
              <div class="theme-bg-primary rounded-lg px-2 py-2">
                <p class="text-[10px] theme-text-muted uppercase tracking-wide mb-0.5">Node</p>
                <p class="text-xs font-medium theme-text-primary">{{ nodeVersion }}</p>
              </div>
            </div>

            <!-- Links -->
            <div class="flex justify-center gap-4">
              <button
                class="flex items-center gap-1.5 text-xs theme-text-muted hover:theme-text-primary transition-colors"
                @click="openLink('https://github.com')"
              >
                <ExternalLink class="w-3 h-3" />
                GitHub
              </button>
              <button
                class="flex items-center gap-1.5 text-xs theme-text-muted hover:theme-text-primary transition-colors"
                @click="openLink('https://laravel.com/docs')"
              >
                <ExternalLink class="w-3 h-3" />
                Laravel Docs
              </button>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-6 py-3 border-t theme-border theme-bg-primary">
            <p class="text-[10px] theme-text-muted text-center">
              Made with <span class="text-red-400">♥</span> for Laravel developers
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
  transform: scale(0.95);
}
</style>

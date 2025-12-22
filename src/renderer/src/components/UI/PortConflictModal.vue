<script setup lang="ts">
import { watch, onUnmounted } from 'vue'
import { X, AlertTriangle, Settings, RefreshCw, PowerOff } from 'lucide-vue-next'

const props = defineProps<{
  show: boolean
  port: number
}>()

const emit = defineEmits<{
  close: []
  openSettings: []
  retry: []
  disableAutoStart: []
}>()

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
        class="fixed inset-0 z-50 flex items-start justify-center pt-[15vh] p-4 bg-black/70 backdrop-blur-sm"
        @click="handleBackdropClick"
      >
        <div
          class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-md overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-5 py-4 border-b theme-border">
            <div class="flex items-center gap-3">
              <div class="p-2 rounded-full bg-yellow-500/20">
                <AlertTriangle class="w-5 h-5 text-yellow-500" />
              </div>
              <div>
                <h2 class="text-base font-semibold theme-text-primary">Port Conflict</h2>
                <p class="text-xs theme-text-muted mt-0.5">Ray/Laradump Server</p>
              </div>
            </div>
            <button
              class="p-1.5 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
              @click="emit('close')"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <!-- Content -->
          <div class="px-5 py-4">
            <p class="text-sm theme-text-secondary mb-4">
              Port <span class="font-mono font-semibold text-yellow-500">{{ port }}</span> is
              already in use by another application. Ray/Laradump debugging is currently
              unavailable.
            </p>

            <div class="space-y-2">
              <button
                @click="emit('openSettings')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <Settings class="w-5 h-5 text-blue-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Change Port</div>
                  <div class="text-xs theme-text-muted">Configure a different port in settings</div>
                </div>
              </button>

              <button
                @click="emit('retry')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <RefreshCw class="w-5 h-5 text-green-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Try Again</div>
                  <div class="text-xs theme-text-muted">
                    Retry starting the server (if you closed the other app)
                  </div>
                </div>
              </button>

              <button
                @click="emit('disableAutoStart')"
                class="w-full flex items-center gap-3 px-4 py-3 rounded-lg theme-bg-primary hover:theme-bg-hover border theme-border transition-colors text-left"
              >
                <PowerOff class="w-5 h-5 text-gray-400" />
                <div>
                  <div class="text-sm font-medium theme-text-primary">Disable Auto-Start</div>
                  <div class="text-xs theme-text-muted">
                    Don't automatically start the server on launch
                  </div>
                </div>
              </button>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-5 py-3 border-t theme-border theme-bg-primary">
            <p class="text-xs theme-text-muted text-center">
              Common culprits: Ray app, another Laradebug instance, or a PHP dev server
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

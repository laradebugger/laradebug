<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { AlertCircle, X } from 'lucide-vue-next'
import MainLayout from './components/Layout/MainLayout.vue'
import ModalContainer from './components/UI/ModalContainer.vue'
import UpdateModal from './components/Settings/UpdateModal.vue'
import { useSettingsStore } from './stores/settingsStore'
import { AI_PROVIDER_OPTIONS } from '@shared/types'

const settingsStore = useSettingsStore()
const isLoading = ref(true)

// Model deprecation notification
const deprecatedModel = ref<{ model: string; provider: string } | null>(null)
let cleanupDeprecatedListener: (() => void) | null = null

function getProviderLabel(provider: string): string {
  return AI_PROVIDER_OPTIONS.find((p) => p.value === provider)?.label || provider
}

function openAISettings() {
  settingsStore.openModal('ai')
  deprecatedModel.value = null
}

onMounted(() => {
  isLoading.value = false

  // Listen for model deprecation warnings from startup check
  cleanupDeprecatedListener = window.electronAPI.onAIModelDeprecated((data) => {
    deprecatedModel.value = data
  })
})

onUnmounted(() => {
  cleanupDeprecatedListener?.()
})
</script>

<template>
  <div v-if="isLoading" class="loading">
    <div class="loading-spinner"></div>
  </div>
  <template v-else>
    <MainLayout />
    <ModalContainer />
    <UpdateModal />

    <!-- Model deprecation toast -->
    <Transition name="toast">
      <div
        v-if="deprecatedModel"
        class="fixed bottom-4 right-4 z-[9999] max-w-sm bg-amber-950 border border-amber-700 rounded-lg shadow-lg p-4"
      >
        <div class="flex items-start gap-3">
          <AlertCircle class="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
          <div class="flex-1 min-w-0">
            <p class="text-sm font-medium text-amber-200">Model unavailable</p>
            <p class="text-xs text-amber-300/80 mt-1">
              Your AI model
              <span class="font-mono">{{ deprecatedModel.model }}</span>
              is no longer available from {{ getProviderLabel(deprecatedModel.provider) }}.
            </p>
            <button
              @click="openAISettings"
              class="mt-2 text-xs text-amber-400 hover:text-amber-300 underline underline-offset-2"
            >
              Open Settings
            </button>
          </div>
          <button
            @click="deprecatedModel = null"
            class="text-amber-500 hover:text-amber-300 flex-shrink-0"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>
    </Transition>
  </template>
</template>

<style scoped>
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  background: var(--bg-primary);
}

.loading-spinner {
  width: 40px;
  height: 40px;
  border: 3px solid var(--border-color);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.toast-enter-active {
  transition: all 0.3s ease-out;
}

.toast-leave-active {
  transition: all 0.2s ease-in;
}

.toast-enter-from {
  opacity: 0;
  transform: translateY(1rem);
}

.toast-leave-to {
  opacity: 0;
  transform: translateX(1rem);
}
</style>

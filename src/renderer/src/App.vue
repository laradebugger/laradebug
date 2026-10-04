<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import MainLayout from './components/Layout/MainLayout.vue'
import ModalContainer from './components/UI/ModalContainer.vue'
import UpdateModal from './components/Settings/UpdateModal.vue'
import { useSettingsStore } from './stores/settingsStore'
import { notify } from './stores/noticeStore'
import { AI_PROVIDER_OPTIONS } from '@shared/types'

const settingsStore = useSettingsStore()
const isLoading = ref(true)

let cleanupDeprecatedListener: (() => void) | null = null

function getProviderLabel(provider: string): string {
  return AI_PROVIDER_OPTIONS.find((p) => p.value === provider)?.label || provider
}

onMounted(() => {
  isLoading.value = false

  // The startup check found the configured AI model is gone from its provider
  cleanupDeprecatedListener = window.electronAPI.onAIModelDeprecated((data) => {
    notify({
      kind: 'warning',
      message: `Your AI model ${data.model} is no longer available from ${getProviderLabel(data.provider)}.`,
      action: { label: 'Open AI settings', run: () => settingsStore.openModal('ai') }
    })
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
</style>

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

// The shared type is the one the runner fills; re-exported for the components that import it from here
export type { HttpRequest } from '@shared/types'
import type { HttpRequest } from '@shared/types'

export const useHttpStore = defineStore('http', () => {
  const requests = ref<HttpRequest[]>([])
  const isEnabled = ref(true)
  const showPanel = ref(false)
  const clearOnRun = ref(true)

  const requestCount = computed(() => requests.value.length)

  function addRequest(request: HttpRequest) {
    requests.value.push(request)
  }

  function addRequests(newRequests: HttpRequest[]) {
    requests.value.push(...newRequests)
    // Auto-show panel when requests are captured
    if (newRequests.length > 0 && isEnabled.value) {
      showPanel.value = true
    }
  }

  function clearRequests() {
    requests.value = []
  }

  function togglePanel() {
    showPanel.value = !showPanel.value
  }

  function setPanelVisible(visible: boolean) {
    showPanel.value = visible
  }

  function setEnabled(enabled: boolean) {
    isEnabled.value = enabled
    if (enabled) {
      showPanel.value = true
    }
  }

  function toggleEnabled() {
    setEnabled(!isEnabled.value)
  }

  return {
    requests,
    isEnabled,
    showPanel,
    clearOnRun,
    requestCount,
    addRequest,
    addRequests,
    clearRequests,
    togglePanel,
    setPanelVisible,
    setEnabled,
    toggleEnabled
  }
})

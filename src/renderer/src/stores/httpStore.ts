import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface HttpRequest {
  id: string
  timestamp: string
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS'
  url: string
  requestHeaders: Record<string, string>
  requestBody: string | null
  statusCode: number | null
  responseHeaders: Record<string, string>
  responseBody: string | null
  duration: number | null
  error: string | null
}

export const useHttpStore = defineStore('http', () => {
  const requests = ref<HttpRequest[]>([])
  const isEnabled = ref(false)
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

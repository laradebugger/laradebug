import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface PailLogEntry {
  id: string
  timestamp: string
  level: 'debug' | 'info' | 'notice' | 'warning' | 'error' | 'critical' | 'alert' | 'emergency'
  message: string
  context?: Record<string, unknown>
  raw: string
}

export const usePailStore = defineStore('pail', () => {
  const logs = ref<PailLogEntry[]>([])
  const isEnabled = ref(true)
  const isRunning = ref(false)
  const showPanel = ref(true)
  const clearOnRun = ref(false)
  const lastError = ref<string | null>(null)

  const logCount = computed(() => logs.value.length)

  function addLog(entry: PailLogEntry) {
    logs.value.push(entry)
  }

  function clearLogs() {
    logs.value = []
    lastError.value = null
  }

  function setError(message: string | null) {
    lastError.value = message
  }

  function clearError() {
    lastError.value = null
  }

  function setEnabled(enabled: boolean) {
    isEnabled.value = enabled
    if (enabled) {
      showPanel.value = true
    }
  }

  function setRunning(running: boolean) {
    isRunning.value = running
  }

  function togglePanel() {
    showPanel.value = !showPanel.value
  }

  function setPanelVisible(visible: boolean) {
    showPanel.value = visible
  }

  function toggleClearOnRun() {
    clearOnRun.value = !clearOnRun.value
  }

  function setClearOnRun(value: boolean) {
    clearOnRun.value = value
  }

  return {
    logs,
    isEnabled,
    isRunning,
    showPanel,
    clearOnRun,
    lastError,
    logCount,
    addLog,
    clearLogs,
    setError,
    clearError,
    setEnabled,
    setRunning,
    togglePanel,
    setPanelVisible,
    toggleClearOnRun,
    setClearOnRun
  }
})

import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { notify, useNoticeStore } from './noticeStore'
import { useSettingsStore } from './settingsStore'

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

  const logCount = computed(() => logs.value.length)

  function addLog(entry: PailLogEntry) {
    logs.value.push(entry)
  }

  function clearLogs() {
    logs.value = []
  }

  // A start failure is one notice under the Logs header; a new failure replaces it. The same
  // failure again (every run of a project without laravel/pail) does not bring a dismissed one back
  let lastError: string | null = null
  function setError(message: string | null) {
    if (!message) {
      clearError()
      return
    }
    if (message === lastError) return
    lastError = message
    notify({
      id: 'pail-start',
      kind: 'error',
      scope: 'logs',
      message: `Pail did not start: ${message}`,
      action: { label: 'Open Preferences', run: () => useSettingsStore().openModal('debugger') }
    })
  }

  function clearError() {
    lastError = null
    useNoticeStore().dismiss('pail-start')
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

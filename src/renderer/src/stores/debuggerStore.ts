import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface DebuggerEvent {
  id: string
  timestamp: string
  type: string
  content: unknown
  label?: string
  origin?: {
    file?: string
    line_number?: number
    function_name?: string
  }
}

export const useDebuggerStore = defineStore('debugger', () => {
  const events = ref<DebuggerEvent[]>([])
  const isListening = ref(false) // Will be set based on installation status
  const showPanel = ref(true)    // Open by default, user can close
  const isInstalled = ref(false) // Whether debugger packages are installed
  const showInstallModal = ref(false)
  const clearOnRun = ref(true)   // Clear events before each execution

  const eventCount = computed(() => events.value.length)

  function addEvent(event: DebuggerEvent) {
    events.value.push(event)
  }

  function clearEvents() {
    events.value = []
  }

  function togglePanel() {
    showPanel.value = !showPanel.value
  }

  function setPanelVisible(visible: boolean) {
    showPanel.value = visible
  }

  function setListening(listening: boolean) {
    isListening.value = listening
  }

  function setInstalled(installed: boolean) {
    isInstalled.value = installed
  }

  function openInstallModal() {
    showInstallModal.value = true
  }

  function closeInstallModal() {
    showInstallModal.value = false
  }

  function toggleClearOnRun() {
    clearOnRun.value = !clearOnRun.value
  }

  return {
    events,
    isListening,
    showPanel,
    isInstalled,
    showInstallModal,
    clearOnRun,
    eventCount,
    addEvent,
    clearEvents,
    togglePanel,
    setPanelVisible,
    setListening,
    setInstalled,
    openInstallModal,
    closeInstallModal,
    toggleClearOnRun
  }
})

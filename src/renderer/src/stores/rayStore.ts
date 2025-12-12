import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export interface RayEvent {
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

export const useRayStore = defineStore('ray', () => {
  const events = ref<RayEvent[]>([])
  const isListening = ref(false) // Will be set based on installation status
  const showPanel = ref(true)    // Open by default, user can close
  const isInstalled = ref(false) // Whether spatie/laravel-ray or laradumps is installed
  const showInstallModal = ref(false)

  const eventCount = computed(() => events.value.length)

  function addEvent(event: RayEvent) {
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

  return {
    events,
    isListening,
    showPanel,
    isInstalled,
    showInstallModal,
    eventCount,
    addEvent,
    clearEvents,
    togglePanel,
    setPanelVisible,
    setListening,
    setInstalled,
    openInstallModal,
    closeInstallModal
  }
})

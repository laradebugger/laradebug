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
  const isListening = ref(true)  // Start listening by default for testing
  const showPanel = ref(true)    // Show panel by default for testing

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

  return {
    events,
    isListening,
    showPanel,
    eventCount,
    addEvent,
    clearEvents,
    togglePanel,
    setPanelVisible,
    setListening
  }
})

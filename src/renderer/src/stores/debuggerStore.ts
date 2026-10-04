import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useSettingsStore } from './settingsStore'
import { foldColorEvent } from './foldColorEvent'

export interface DebuggerEvent {
  id: string
  timestamp: string
  type: string
  content: unknown
  label?: string
  level?: 'error' | 'warning' | null
  origin?: {
    file?: string
    line_number?: number
    function_name?: string
  }
}

export interface ExecutionContext {
  executionId: string
  startTime: string
  endTime: string | null
}

export const useDebuggerStore = defineStore('debugger', () => {
  const settingsStore = useSettingsStore()

  const events = ref<DebuggerEvent[]>([])
  const isListening = ref(false) // Will be set based on installation status
  const ports = ref<number[]>([]) // what the servers bound, from ray:status; the Dumps panel's empty hint
  const showPanel = ref(true) // Open by default, user can close
  const isInstalled = ref(false) // Whether debugger packages are installed
  const showInstallModal = ref(false)
  const clearOnRun = ref(true) // Clear events before each execution

  // Execution context for filtering
  const currentExecutionContext = ref<ExecutionContext | null>(null)
  const filterToCurrentExecution = ref(true) // Filter to current execution by default

  // Filter events by execution time window (with configurable grace period after end)
  const filteredEvents = computed(() => {
    if (!filterToCurrentExecution.value || !currentExecutionContext.value) {
      return events.value
    }

    const ctx = currentExecutionContext.value
    const startTime = new Date(ctx.startTime).getTime()
    // Add grace period after execution ends (configurable in settings)
    const gracePeriod = settingsStore.settings.debuggerGracePeriod ?? 5000
    const endTime = ctx.endTime
      ? new Date(ctx.endTime).getTime() + gracePeriod
      : Date.now() + gracePeriod

    return events.value.filter((event) => {
      const eventTime = new Date(event.timestamp).getTime()
      return eventTime >= startTime && eventTime <= endTime
    })
  })

  const eventCount = computed(() => filteredEvents.value.length)
  const totalEventCount = computed(() => events.value.length)

  function addEvent(event: DebuggerEvent) {
    if (foldColorEvent(events.value, event)) return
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
    if (!listening) ports.value = []
  }

  function setPorts(bound: number[]) {
    ports.value = bound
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

  function setCurrentExecutionContext(executionId: string, startTime: string) {
    currentExecutionContext.value = {
      executionId,
      startTime,
      endTime: null
    }
  }

  function endCurrentExecutionContext() {
    if (currentExecutionContext.value) {
      currentExecutionContext.value.endTime = new Date().toISOString()
    }
  }

  function toggleFilterToCurrentExecution() {
    filterToCurrentExecution.value = !filterToCurrentExecution.value
  }

  return {
    events,
    filteredEvents,
    isListening,
    ports,
    showPanel,
    isInstalled,
    showInstallModal,
    clearOnRun,
    currentExecutionContext,
    filterToCurrentExecution,
    eventCount,
    totalEventCount,
    addEvent,
    clearEvents,
    togglePanel,
    setPanelVisible,
    setListening,
    setPorts,
    setInstalled,
    openInstallModal,
    closeInstallModal,
    toggleClearOnRun,
    setCurrentExecutionContext,
    endCurrentExecutionContext,
    toggleFilterToCurrentExecution
  }
})

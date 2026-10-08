import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useSettingsStore } from './settingsStore'
import { foldEvent } from './foldColorEvent'
import { notify } from './noticeStore'
import type { DebuggerEvent, SQLQuery } from '@shared/types'
import { usePailStore } from './pailStore'
import { queryFromDump, logFromDump } from '../utils/dumpCaptures'

// one shape across main and the renderer (source, line, colour, level included)
export type { DebuggerEvent }

export interface ExecutionContext {
  executionId: string
  startTime: string
  endTime: string | null
}

export const useDebuggerStore = defineStore('debugger', () => {
  const settingsStore = useSettingsStore()

  const events = ref<DebuggerEvent[]>([])
  // queries ray() / ds() reported: the Queries panel lists them after the run's own
  const queries = ref<SQLQuery[]>([])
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

  // one key per dump: ray and LaraDumps reuse an id for every call on the same ray() instance
  let seq = 0
  function addEvent(event: DebuggerEvent) {
    // commands from ray() / ds(): act on them, never list them
    if (event.type === 'clear_all') {
      events.value = []
      return
    }
    if (event.type === 'remove') {
      events.value = events.value.filter((e) => e.id !== event.id)
      return
    }
    if (event.type === 'notify') {
      notify({ kind: 'info', message: String(event.content ?? ''), scope: 'dumps' })
      return
    }
    // queries and logs have panels of their own
    const query = queryFromDump(event)
    if (query) {
      queries.value.push(query)
      return
    }
    const log = logFromDump(event)
    if (log) {
      usePailStore().addLog(log)
      return
    }
    if (foldEvent(events.value, event)) return
    events.value.push({ ...event, seq: ++seq })
  }

  /** Answer a ray()->pause(): the script goes on, or stops */
  async function releaseLock(event: DebuggerEvent, stop: boolean) {
    await window.electronAPI.debuggerReleaseLock(String(event.content ?? ''), stop)
    const listed = events.value.find((e) => e.seq === event.seq)
    if (listed) listed.paused = stop ? 'stopped' : 'continued'
  }

  function clearEvents() {
    events.value = []
    queries.value = []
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
    queries,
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
    releaseLock,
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

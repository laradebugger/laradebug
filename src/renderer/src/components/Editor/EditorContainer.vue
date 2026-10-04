<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useFileStore } from '../../stores/fileStore'
import { useTinker } from '../../composables/useTinker'
import CodeEditor, { type RunMarker } from './CodeEditor.vue'
import OutputPanel from './OutputPanel.vue'
import DataPanel from './DataPanel.vue'
import EventsPanel from './EventsPanel.vue'
import HistoryModal from './HistoryModal.vue'
import DebuggerInstallModal from './DebuggerInstallModal.vue'
import CaptureSettingsModal from './CaptureSettingsModal.vue'
import InfoModal from '../UI/InfoModal.vue'
import AIAssistantPanel from './AIAssistantPanel.vue'
import FileTabs from '../Tabs/FileTabs.vue'
import DatabasePanel from '../Database/DatabasePanel.vue'
import RemoteServersModal from '../Settings/RemoteServersModal.vue'
import {
  Play,
  Square,
  Trash2,
  PanelsLeftBottom,
  History,
  Loader2,
  Save,
  Info,
  Settings2,
  Sparkles,
  Database,
  ChevronDown,
  Monitor,
  Globe,
  WandSparkles,
  PanelLeft,
  AlertTriangle
} from 'lucide-vue-next'
import { storeToRefs } from 'pinia'
import { useUIStore } from '../../stores/uiStore'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useDebugger } from '../../composables/useDebugger'
import { usePailStore } from '../../stores/pailStore'
import { usePail } from '../../composables/usePail'
import { useHttpStore } from '../../stores/httpStore'
import { useHistoryStore } from '../../stores/historyStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useAI } from '../../composables/useAI'
import { formatPhpCode } from '../../utils/phpFormatter'
import NoticeBar from '../UI/NoticeBar.vue'

const emit = defineEmits<{
  (e: 'openFileSearch'): void
}>()

const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const fileStore = useFileStore()
const debuggerStore = useDebuggerStore()
const pailStore = usePailStore()
const httpStore = useHttpStore()
const historyStore = useHistoryStore()
const settingsStore = useSettingsStore()
const databaseStore = useDatabaseStore()
const uiStore = useUIStore()
const { sidebarCollapsed } = storeToRefs(uiStore)
const { toggleSidebar } = uiStore
const { isEnabled: isAIEnabled, isConfigured: isAIConfigured } = useAI()

// Computed for file editing mode
const isFileEditMode = computed(() => !!fileStore.activeFileId)
const activeOpenFile = computed(() => fileStore.activeFile)
const { toggleServer } = useDebugger()
const { toggle: togglePail } = usePail(() => projectPath.value)

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, cancel, clearOutput } = useTinker()

// Environment badge
const projectEnv = ref<string>('unknown')

// Execution target dropdown
const showTargetDropdown = ref(false)
const confirmedRemoteIds = ref<Set<string>>(new Set()) // per-session confirmation per config
const showRemoteConfirmDialog = ref(false)
const pendingRemoteTarget = ref<string | null>(null) // config id pending confirmation

const hasSshConfigs = computed(() => (projectStore.activeProject?.sshConfigs?.length ?? 0) > 0)
const executionTarget = computed(() => sessionStore.activeSession?.executionTarget ?? 'local')
const isRemote = computed(() => executionTarget.value !== 'local')
const activeSshConfig = computed(() =>
  projectStore.activeProject?.sshConfigs?.find((c) => c.id === executionTarget.value)
)
const pendingRemoteConfig = computed(() =>
  pendingRemoteTarget.value
    ? projectStore.activeProject?.sshConfigs?.find((c) => c.id === pendingRemoteTarget.value)
    : null
)

function handleTargetSelect(targetId: string) {
  showTargetDropdown.value = false

  if (targetId !== 'local' && !confirmedRemoteIds.value.has(targetId)) {
    pendingRemoteTarget.value = targetId
    showRemoteConfirmDialog.value = true
    return
  }

  applyTarget(targetId)
}

function applyTarget(targetId: string) {
  const session = sessionStore.activeSession
  if (session) {
    sessionStore.setExecutionTarget(session.projectId, targetId)
  }
}

function confirmRemoteSwitch() {
  showRemoteConfirmDialog.value = false
  if (pendingRemoteTarget.value) {
    confirmedRemoteIds.value.add(pendingRemoteTarget.value)
    applyTarget(pendingRemoteTarget.value)
    pendingRemoteTarget.value = null
  }
}

function cancelRemoteSwitch() {
  showRemoteConfirmDialog.value = false
  pendingRemoteTarget.value = null
}

// Close target dropdown when clicking outside
function handleClickOutsideDropdown(e: MouseEvent) {
  if (showTargetDropdown.value) {
    const target = e.target as HTMLElement
    if (!target.closest('.target-dropdown-container')) {
      showTargetDropdown.value = false
    }
  }
}

// Remote servers modal (opened from "Manage/Add remote..." in target dropdown)
const showRemoteServersModal = ref(false)

// Info modal
const showInfo = ref(false)

// Capture settings modal
const showCaptureSettings = ref(false)

// AI Assistant panel
const showAIAssistant = ref(false)

function toggleAIAssistant() {
  // If AI is not enabled or not configured, open settings instead
  if (!isAIEnabled.value || !isAIConfigured.value) {
    settingsStore.openModal('ai')
    return
  }
  showAIAssistant.value = !showAIAssistant.value
}

// Loading overlay for project transitions
const isLoadingProject = ref(false)

async function loadProjectEnv() {
  if (projectPath.value) {
    const result = await window.electronAPI.getProjectEnv(projectPath.value)
    projectEnv.value = result.env
  }
}

async function checkDebuggerInstallation() {
  if (projectPath.value) {
    const hasDebugger = await window.electronAPI.checkDebuggerInstalled(projectPath.value)
    debuggerStore.setInstalled(hasDebugger)
    // Auto-enable Debugger listening if package is installed
    debuggerStore.setListening(hasDebugger)
  }
}

// Reload environment and check debugger packages when project changes
watch(
  projectPath,
  () => {
    loadProjectEnv()
    checkDebuggerInstallation()
  },
  { immediate: true }
)

const envType = computed(() => {
  if (isRemote.value) {
    return activeSshConfig.value?.environment ?? 'staging'
  }
  return projectEnv.value === 'production' ? 'production' : 'local'
})

const envLabel = computed(() => {
  if (isRemote.value) {
    const label = activeSshConfig.value?.label || activeSshConfig.value?.host || 'Remote'
    const env = activeSshConfig.value?.environment ?? 'staging'
    return `${env.toUpperCase()} (${label})`
  }
  return (projectEnv.value ?? 'unknown').toUpperCase()
})

const envBadgeClasses = computed(() => {
  switch (envType.value) {
    case 'production':
      return 'bg-red-500/20 text-red-400 border border-red-500/30'
    case 'staging':
      return 'bg-orange-500/20 text-orange-400 border border-orange-500/30'
    case 'testing':
      return 'bg-blue-500/20 text-blue-400 border border-blue-500/30'
    default:
      return 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
  }
})

const envDotClass = computed(() => {
  switch (envType.value) {
    case 'production':
      return 'bg-red-400'
    case 'staging':
      return 'bg-orange-400'
    case 'testing':
      return 'bg-blue-400'
    default:
      return 'bg-emerald-400'
  }
})

// Resizable split pane - all values in percentages
// Default: Code 40%, Output 30%, Data 15%, Events 15%
const codeWidth = ref(40)
const aiPanelWidth = ref(25)
const dataPanelWidth = ref(15)
const eventsPanelWidth = ref(15)
const isResizing = ref(false)
const isResizingAI = ref(false)
const isResizingData = ref(false)
const isResizingEvents = ref(false)
const isResizingDatabase = ref(false)
const databasePanelHeight = ref(30) // percentage
const containerRef = ref<HTMLDivElement | null>(null)

// Minimum panel width: 400px on screens > 1920px, 10% otherwise
const getMinPanelWidth = () => {
  if (window.innerWidth > 1920) {
    // Calculate percentage needed for 400px minimum
    return (400 / window.innerWidth) * 100
  }
  return 10
}
let MIN_PANEL_WIDTH = getMinPanelWidth()

// Computed panel visibility - show when they have data or were previously shown
const showData = computed(() => {
  const hasSqlData = (activeSession.value?.sqlQueries?.length ?? 0) > 0
  const hasHttpData = httpStore.requestCount > 0
  return hasSqlData || hasHttpData || hasShownData.value
})

const showEvents = computed(() => {
  return debuggerStore.eventCount > 0 || pailStore.logCount > 0 || hasShownEvents.value
})

// Track first-time visibility for accordion animation
const hasShownData = ref(false)
const hasShownEvents = ref(false)

// Computed delays for accordion effect (staggered entrance)
const ACCORDION_DELAY = 450

const dataDelayMs = computed(() => {
  if (hasShownData.value) return 0
  return 0 // Data panel is always first
})

const eventsDelayMs = computed(() => {
  if (hasShownEvents.value) return 0
  if (showData.value && !hasShownData.value) return ACCORDION_DELAY
  return 0
})

// JavaScript transition hooks for accordion effect
function onBeforeEnterData(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${dataDelayMs.value}ms`
}
function onAfterEnterData(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

function onBeforeEnterEvents(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = `${eventsDelayMs.value}ms`
}
function onAfterEnterEvents(el: Element) {
  const htmlEl = el as HTMLElement
  htmlEl.style.transitionDelay = '0ms'
}

// Check if there's any data to clear
const hasDataToClear = computed(() => {
  return !!(
    activeSession.value?.result ||
    (activeSession.value?.sqlQueries?.length ?? 0) > 0 ||
    debuggerStore.eventCount > 0 ||
    pailStore.logCount > 0 ||
    httpStore.requestCount > 0
  )
})

// Count enabled capture options
const enabledCaptureCount = computed(() => {
  let count = 0
  if (activeSession.value?.showSqlPanel) count++
  if (httpStore.isEnabled) count++
  if (debuggerStore.isListening) count++
  if (pailStore.isEnabled) count++
  return count
})

// Code ↔ Output resize
function startResize(e: MouseEvent) {
  isResizing.value = true
  document.addEventListener('mousemove', onResize)
  document.addEventListener('mouseup', stopResize)
  e.preventDefault()
}

function onResize(e: MouseEvent) {
  if (!isResizing.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const newPosition = ((e.clientX - rect.left) / rect.width) * 100
  const maxCodeWidth =
    100 -
    MIN_PANEL_WIDTH -
    (showData.value ? dataPanelWidth.value : 0) -
    (showEvents.value ? eventsPanelWidth.value : 0)
  codeWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxCodeWidth, newPosition))
}

function stopResize() {
  isResizing.value = false
  document.removeEventListener('mousemove', onResize)
  document.removeEventListener('mouseup', stopResize)
}

// Code ↔ AI resize
function startResizeAI(e: MouseEvent) {
  isResizingAI.value = true
  document.addEventListener('mousemove', onResizeAI)
  document.addEventListener('mouseup', stopResizeAI)
  e.preventDefault()
}

function onResizeAI(e: MouseEvent) {
  if (!isResizingAI.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const posFromLeft = ((e.clientX - rect.left) / rect.width) * 100
  const newWidth = posFromLeft - codeWidth.value

  // Calculate max based on remaining space
  const maxFromLayout =
    100 -
    codeWidth.value -
    MIN_PANEL_WIDTH -
    (showData.value ? dataPanelWidth.value : 0) -
    (showEvents.value ? eventsPanelWidth.value : 0)

  // Also cap at pixel-based max (550px for >1920px screens, 400px otherwise)
  const maxAIPanelPx = window.innerWidth > 1920 ? 550 : 400
  const maxFromPixels = (maxAIPanelPx / rect.width) * 100

  const maxAIWidth = Math.min(maxFromLayout, maxFromPixels)
  aiPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxAIWidth, newWidth))
}

function stopResizeAI() {
  isResizingAI.value = false
  document.removeEventListener('mousemove', onResizeAI)
  document.removeEventListener('mouseup', stopResizeAI)
}

// Output ↔ Data resize
function startResizeData(e: MouseEvent) {
  isResizingData.value = true
  document.addEventListener('mousemove', onResizeData)
  document.addEventListener('mouseup', stopResizeData)
  e.preventDefault()
}

function onResizeData(e: MouseEvent) {
  if (!isResizingData.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const eventsWidth = showEvents.value ? eventsPanelWidth.value : 0
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const newWidth = posFromRight - eventsWidth
  const maxDataWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - eventsWidth
  dataPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxDataWidth, newWidth))
}

function stopResizeData() {
  isResizingData.value = false
  document.removeEventListener('mousemove', onResizeData)
  document.removeEventListener('mouseup', stopResizeData)
}

// Data ↔ Events resize
function startResizeEvents(e: MouseEvent) {
  isResizingEvents.value = true
  document.addEventListener('mousemove', onResizeEvents)
  document.addEventListener('mouseup', stopResizeEvents)
  e.preventDefault()
}

function onResizeEvents(e: MouseEvent) {
  if (!isResizingEvents.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const posFromRight = ((rect.right - e.clientX) / rect.width) * 100
  const dataWidth = showData.value ? dataPanelWidth.value : 0
  const maxEventsWidth = 100 - codeWidth.value - MIN_PANEL_WIDTH - dataWidth
  eventsPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(maxEventsWidth, posFromRight))
}

function stopResizeEvents() {
  isResizingEvents.value = false
  document.removeEventListener('mousemove', onResizeEvents)
  document.removeEventListener('mouseup', stopResizeEvents)
}

// Database panel vertical resize (height)
function startResizeDatabase(e: MouseEvent) {
  isResizingDatabase.value = true
  document.addEventListener('mousemove', onResizeDatabase)
  document.addEventListener('mouseup', stopResizeDatabase)
  e.preventDefault()
}

function onResizeDatabase(e: MouseEvent) {
  if (!isResizingDatabase.value || !containerRef.value) return

  const rect = containerRef.value.getBoundingClientRect()
  const posFromTop = ((e.clientY - rect.top) / rect.height) * 100
  const editorMinHeight = 30
  const dbMinHeight = 15
  databasePanelHeight.value = Math.max(
    dbMinHeight,
    Math.min(100 - editorMinHeight, 100 - posFromTop)
  )
}

function stopResizeDatabase() {
  isResizingDatabase.value = false
  document.removeEventListener('mousemove', onResizeDatabase)
  document.removeEventListener('mouseup', stopResizeDatabase)
}

// Optimize panels: cap side panels at max width, enforce min width, allocate 60% to editor, 40% to output
function optimizePanels() {
  if (!containerRef.value) return

  // Recalculate minimum for current screen size
  MIN_PANEL_WIDTH = getMinPanelWidth()

  const containerWidth = containerRef.value.getBoundingClientRect().width
  const screenWidth = window.innerWidth

  // AI panel gets 550px max on large screens (>1920px), 400px otherwise
  const maxAIPanelPx = screenWidth > 1920 ? 550 : 400
  const maxAIPanelPercent = (maxAIPanelPx / containerWidth) * 100

  // Other panels stay at 400px max
  const maxPanelPx = 400
  const maxPanelPercent = (maxPanelPx / containerWidth) * 100

  // Cap side panels at their max widths, enforce min widths
  if (showAIAssistant.value) {
    aiPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(aiPanelWidth.value, maxAIPanelPercent))
  }
  if (showData.value) {
    dataPanelWidth.value = Math.max(
      MIN_PANEL_WIDTH,
      Math.min(dataPanelWidth.value, maxPanelPercent)
    )
  }
  if (showEvents.value) {
    eventsPanelWidth.value = Math.max(
      MIN_PANEL_WIDTH,
      Math.min(eventsPanelWidth.value, maxPanelPercent)
    )
  }

  // Calculate remaining space
  const aiWidth = showAIAssistant.value ? aiPanelWidth.value : 0
  const dataWidth = showData.value ? dataPanelWidth.value : 0
  const eventsWidth = showEvents.value ? eventsPanelWidth.value : 0
  const remaining = 100 - aiWidth - dataWidth - eventsWidth

  // 60% code, 40% output (output is flex-1 so automatic)
  codeWidth.value = remaining * 0.6
}

const activeSession = computed(() => sessionStore.activeSession)

// Watch panels to track when they've been shown (for accordion animation)
// and optimize layout when panels open/close
watch(showData, (visible) => {
  if (visible && !hasShownData.value) {
    hasShownData.value = true
  }
  // Optimize layout when panel visibility changes
  nextTick(() => optimizePanels())
})

watch(showEvents, (visible) => {
  if (visible && !hasShownEvents.value) {
    hasShownEvents.value = true
  }
  // Optimize layout when panel visibility changes
  nextTick(() => optimizePanels())
})

// Optimize layout when AI panel is toggled
watch(showAIAssistant, () => {
  nextTick(() => optimizePanels())
})

// Initialize session when project is selected and load saved code
watch(
  () => projectStore.activeProject,
  async (project) => {
    if (project) {
      // Show loading overlay to hide layout shift
      isLoadingProject.value = true
      const loadingStart = Date.now()

      // Clear all panel data when switching projects
      if (activeSession.value) {
        clearOutput(project.id)
      }
      httpStore.clearRequests()
      debuggerStore.clearEvents()
      pailStore.clearLogs()
      // Reset accordion animation tracking
      hasShownData.value = false
      hasShownEvents.value = false

      // Set active project (creates session if needed)
      sessionStore.setActiveProject(project.id)

      // Load saved editor state
      try {
        const savedState = await window.electronAPI.getEditorState(project.id)
        if (savedState?.code) {
          sessionStore.updateCode(project.id, savedState.code)
        }
      } catch (e) {
        console.error('Failed to load editor state:', e)
      }

      // Load history
      historyStore.loadHistory(project.id)

      // Optimize panel layout after project loads
      nextTick(() => {
        optimizePanels()

        // Hide loading overlay after minimum 500ms
        const elapsed = Date.now() - loadingStart
        const remaining = Math.max(0, 500 - elapsed)
        setTimeout(() => {
          isLoadingProject.value = false
        }, remaining)
      })
    }
  },
  { immediate: true }
)

// Save code to persistence when it changes (debounced)
let saveTimeout: ReturnType<typeof setTimeout> | null = null
watch(
  () => activeSession.value?.code,
  (code) => {
    if (code !== undefined && projectStore.activeProject) {
      if (saveTimeout) clearTimeout(saveTimeout)
      saveTimeout = setTimeout(() => {
        window.electronAPI.saveEditorState(projectStore.activeProject!.id, code)
      }, 1000)
    }
  }
)

function handleCodeChange(code: string) {
  if (projectStore.activeProject) {
    sessionStore.updateCode(projectStore.activeProject.id, code)
  }
}

const isFormatting = ref(false)
const formatError = ref<string | null>(null)

async function handleFormatCode() {
  if (!projectStore.activeProject || !activeSession.value?.code?.trim()) return

  isFormatting.value = true
  formatError.value = null

  try {
    const result = await formatPhpCode(activeSession.value.code)
    if (result.success) {
      sessionStore.updateCode(projectStore.activeProject.id, result.code)
    } else {
      formatError.value = result.error || 'Format failed'
      setTimeout(() => { formatError.value = null }, 3000)
    }
  } catch (err) {
    formatError.value = 'Unexpected error during formatting'
    setTimeout(() => { formatError.value = null }, 3000)
  } finally {
    isFormatting.value = false
  }
}

async function handleExecute() {
  if (projectStore.activeProject) {
    codeEditorRef.value?.setRunMarkers([])
    await execute(projectStore.activeProject.id)
  }
}

async function handleCancel() {
  if (projectStore.activeProject) {
    await cancel(projectStore.activeProject.id)
  }
}

// Clear just the tinker output
function handleClearOutput() {
  if (projectStore.activeProject) {
    clearOutput(projectStore.activeProject.id)
  }
}

// Clear all panels (output + SQL + HTTP + Debugger + Pail)
function handleClearAllPanels() {
  if (projectStore.activeProject) {
    clearOutput(projectStore.activeProject.id)
    sessionStore.clearSqlQueries(projectStore.activeProject.id)
  }
  httpStore.clearRequests()
  debuggerStore.clearEvents()
  pailStore.clearLogs()
  // Reset accordion animation tracking so panels close
  hasShownData.value = false
  hasShownEvents.value = false
}

// Legacy function for Clear button - clears all
function handleClear() {
  handleClearAllPanels()
}

async function handleToggleDebugger() {
  if (!debuggerStore.isListening && !debuggerStore.isInstalled) {
    debuggerStore.openInstallModal()
    return
  }
  await toggleServer()
}

async function handleTogglePail() {
  await togglePail()
}

function handleCloseDataPanel() {
  // Clear all data so the panel actually closes
  if (projectStore.activeProject) {
    sessionStore.clearSqlQueries(projectStore.activeProject.id)
  }
  httpStore.clearRequests()
  hasShownData.value = false
}

function handleCloseEventsPanel() {
  // Clear all data so the panel actually closes
  debuggerStore.clearEvents()
  pailStore.clearLogs()
  hasShownEvents.value = false
}

function insertCode(code: string) {
  if (projectStore.activeProject && activeSession.value) {
    // Switch back to Tinker mode if in file edit mode
    if (isFileEditMode.value) {
      fileStore.clearActiveFile()
    }
    const currentCode = activeSession.value.code
    const newCode = currentCode ? currentCode + '\n' + code : code
    sessionStore.updateCode(projectStore.activeProject.id, newCode)
  }
}

// File editing handlers
function handleFileContentChange(content: string) {
  if (fileStore.activeFileId) {
    fileStore.updateFileContent(fileStore.activeFileId, content)
  }
}

async function handleFileSave() {
  if (fileStore.activeFileId) {
    await fileStore.saveFile(fileStore.activeFileId)
  }
}

// Switch back to Tinker mode (deselect file)
function handleBackToTinker() {
  fileStore.clearActiveFile()
}

// Listen for menu execute command (Cmd+R)
let unsubscribeExecute: (() => void) | null = null
let unsubscribeShowShortcuts: (() => void) | null = null
let unsubscribeCloseTab: (() => void) | null = null
let unsubscribeNextTab: (() => void) | null = null
let unsubscribePrevTab: (() => void) | null = null
let unsubscribeFocusEditor: (() => void) | null = null
let unsubscribeFocusOutput: (() => void) | null = null
let unsubscribeClearOutput: (() => void) | null = null
let unsubscribeClearAllPanels: (() => void) | null = null
let unsubscribeAutoLayout: (() => void) | null = null

// Refs for focus management
const codeEditorRef = ref<InstanceType<typeof CodeEditor> | null>(null)
const outputPanelRef = ref<InstanceType<typeof OutputPanel> | null>(null)

// Mark the lines the last run failed or warned on; the editor clears them on the next edit
watch(
  () => activeSession.value?.result,
  (result) => {
    const editor = codeEditorRef.value
    if (!editor || isFileEditMode.value) return
    if (!result) return editor.setRunMarkers([])
    const markers: RunMarker[] = []
    if (result.parseError) {
      markers.push({
        line: result.parseError.line,
        message: result.parseError.message,
        severity: 'error'
      })
    }
    if (result.exception?.line) {
      markers.push({
        line: result.exception.line,
        message: `${result.exception.class}: ${result.exception.message}`,
        severity: 'error'
      })
    }
    for (const block of result.blocks) {
      if (block.kind === 'warning' && block.line) {
        markers.push({
          line: block.line,
          message: `${block.level}: ${block.message}`,
          severity: 'warning'
        })
      }
    }
    editor.setRunMarkers(markers)
  }
)

// Track previous file for CMD+E restore
const previousFileId = ref<string | null>(null)

// Handle window resize to adjust panel widths for different screen sizes
function handleWindowResize() {
  // Recalculate minimum panel width for new screen size
  MIN_PANEL_WIDTH = getMinPanelWidth()
  optimizePanels()
}

// Close active tab (Cmd+W)
async function handleCloseTab() {
  if (fileStore.activeFileId) {
    await fileStore.requestCloseFile(fileStore.activeFileId)
  }
}

// Navigate to next tab (Ctrl+Tab)
function handleNextTab() {
  const files = fileStore.openFiles
  if (files.length <= 1) return

  const currentIndex = files.findIndex((f) => f.id === fileStore.activeFileId)
  const nextIndex = (currentIndex + 1) % files.length
  fileStore.setActiveFile(files[nextIndex].id)
}

// Navigate to previous tab (Ctrl+Shift+Tab)
function handlePrevTab() {
  const files = fileStore.openFiles
  if (files.length <= 1) return

  const currentIndex = files.findIndex((f) => f.id === fileStore.activeFileId)
  const prevIndex = (currentIndex - 1 + files.length) % files.length
  fileStore.setActiveFile(files[prevIndex].id)
}

onMounted(() => {
  document.addEventListener('click', handleClickOutsideDropdown)
  unsubscribeExecute = window.electronAPI.onMenuExecute(() => {
    handleExecute()
  })
  unsubscribeShowShortcuts = window.electronAPI.onMenuShowShortcuts(() => {
    showInfo.value = true
  })
  unsubscribeCloseTab = window.electronAPI.onMenuCloseTab(() => {
    handleCloseTab()
  })
  unsubscribeNextTab = window.electronAPI.onMenuNextTab(() => {
    handleNextTab()
  })
  unsubscribePrevTab = window.electronAPI.onMenuPrevTab(() => {
    handlePrevTab()
  })
  unsubscribeFocusEditor = window.electronAPI.onMenuFocusEditor(() => {
    // Restore previous file if we have one
    if (previousFileId.value && !isFileEditMode.value) {
      fileStore.setActiveFile(previousFileId.value)
    }
    // Focus happens after Vue updates the DOM
    nextTick(() => codeEditorRef.value?.focus())
  })
  unsubscribeFocusOutput = window.electronAPI.onMenuFocusOutput(() => {
    // Save current file before switching to tinker
    if (isFileEditMode.value && fileStore.activeFileId) {
      previousFileId.value = fileStore.activeFileId
      handleBackToTinker()
    }
    outputPanelRef.value?.focus()
  })
  unsubscribeClearOutput = window.electronAPI.onMenuClearOutput(() => {
    handleClearOutput()
  })
  unsubscribeClearAllPanels = window.electronAPI.onMenuClearAllPanels(() => {
    handleClearAllPanels()
  })
  unsubscribeAutoLayout = window.electronAPI.onMenuAutoLayout(() => {
    optimizePanels()
  })
  window.addEventListener('resize', handleWindowResize)
})

onUnmounted(() => {
  unsubscribeExecute?.()
  unsubscribeShowShortcuts?.()
  unsubscribeCloseTab?.()
  unsubscribeNextTab?.()
  unsubscribePrevTab?.()
  unsubscribeFocusEditor?.()
  unsubscribeFocusOutput?.()
  unsubscribeClearOutput?.()
  unsubscribeClearAllPanels?.()
  unsubscribeAutoLayout?.()
  window.removeEventListener('resize', handleWindowResize)
  document.removeEventListener('click', handleClickOutsideDropdown)
})

defineExpose({
  insertCode
})
</script>

<template>
  <div
    id="editor-container"
    tabindex="-1"
    class="flex flex-col h-full overflow-hidden theme-bg-primary relative outline-none"
  >
    <!-- Loading overlay for project transitions -->
    <Transition name="fade">
      <div
        v-if="isLoadingProject"
        class="absolute inset-0 z-50 flex items-center justify-center theme-bg-primary"
      >
        <div class="flex flex-col items-center gap-3">
          <Loader2 class="w-8 h-8 animate-spin text-accent" />
          <span class="text-sm theme-text-muted">Loading project...</span>
        </div>
      </div>
    </Transition>

    <!-- Toolbar -->
    <div
      class="flex items-center justify-between px-3 py-2 theme-bg-primary border-b transition-colors"
      :class="isRemote ? 'border-orange-500/50' : 'theme-border'"
    >
      <!-- Left: Environment Badge -->
      <div class="flex items-center gap-2">
        <button
          v-if="sidebarCollapsed"
          @click="toggleSidebar"
          class="flex items-center justify-center w-6 h-6 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
          title="Expand sidebar (⌘B)"
        >
          <PanelLeft class="w-4 h-4" />
        </button>
        <div
          class="flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-semibold uppercase tracking-wide"
          :class="envBadgeClasses"
          :title="projectPath"
        >
          <span
            class="w-2 h-2 rounded-full"
            :class="envDotClass"
          ></span>
          {{ envLabel }}
        </div>
      </div>

      <!-- Center: Optimize Panels Button -->
      <div class="flex items-center gap-2">
        <button
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-md border theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
          style="border-color: var(--border-color)"
          @click="optimizePanels"
          title="Auto-arrange panels (⌘⇧A) — 400px max for side panels, 60/40 editor/output"
        >
          <PanelsLeftBottom class="w-3.5 h-3.5" />
          Auto Layout
        </button>
      </div>

      <!-- Right: Clear and Run buttons (Tinker mode) / Save button (File mode) -->
      <div class="flex gap-2 flex-shrink-0">
        <template v-if="isFileEditMode">
          <button
            class="btn btn-primary text-sm"
            @click="handleFileSave"
            :disabled="!activeOpenFile?.isDirty"
          >
            <Save class="w-3.5 h-3.5" />
            {{ activeOpenFile?.isDirty ? 'Save' : 'Saved' }}
          </button>
        </template>
        <template v-else>
          <button
            class="px-2 py-1 text-xs theme-text-muted hover:text-blue-400 transition-colors"
            @click="showInfo = true"
            title="App info & shortcuts"
          >
            <Info class="w-3.5 h-3.5" />
          </button>
          <button class="btn btn-danger text-sm" @click="handleClear" :disabled="!hasDataToClear">
            <Trash2 class="w-3.5 h-3.5" />
            Clear
          </button>

          <!-- Execution Target Dropdown -->
          <div class="relative target-dropdown-container">
            <button
              class="flex items-center gap-1.5 px-4 py-2 text-sm font-medium rounded-md border transition-colors"
              :class="
                isRemote
                  ? 'bg-orange-500/15 text-orange-400 border-orange-500/30 hover:bg-orange-500/25'
                  : 'theme-text-muted theme-border hover:theme-text-primary hover:theme-bg-hover'
              "
              @click="showTargetDropdown = !showTargetDropdown"
            >
              <Monitor v-if="!isRemote" class="w-3.5 h-3.5" />
              <Globe v-else class="w-3.5 h-3.5" />
              <span>{{ isRemote ? (activeSshConfig?.label || 'Remote') : 'Local' }}</span>
              <ChevronDown class="w-3 h-3" />
            </button>

            <!-- Dropdown Menu -->
            <div
              v-if="showTargetDropdown"
              class="absolute right-0 top-full mt-1 w-48 rounded-md border theme-border theme-bg-secondary shadow-xl z-50 overflow-hidden"
            >
              <!-- Local option -->
              <button
                class="flex items-center gap-2 w-full px-3 py-2 text-sm text-left transition-colors"
                :class="
                  !isRemote
                    ? 'theme-bg-hover theme-text-primary'
                    : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
                "
                @click="handleTargetSelect('local')"
              >
                <span
                  class="w-2 h-2 rounded-full"
                  :class="!isRemote ? 'bg-emerald-400' : 'bg-gray-500'"
                ></span>
                <Monitor class="w-3.5 h-3.5" />
                <span>Local</span>
              </button>

              <!-- Remote options (one per SSH config) -->
              <button
                v-for="config in projectStore.activeProject?.sshConfigs"
                :key="config.id"
                class="flex items-center gap-2 w-full px-3 py-2 text-sm text-left transition-colors"
                :class="
                  executionTarget === config.id
                    ? 'bg-orange-500/10 text-orange-400'
                    : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
                "
                @click="handleTargetSelect(config.id)"
              >
                <span
                  class="text-[9px] font-bold uppercase px-1 py-0.5 rounded"
                  :class="{
                    'bg-red-500/20 text-red-400': config.environment === 'production',
                    'bg-orange-500/20 text-orange-400': config.environment === 'staging' || !config.environment,
                    'bg-blue-500/20 text-blue-400': config.environment === 'testing',
                    'bg-emerald-500/20 text-emerald-400': config.environment === 'development'
                  }"
                >
                  {{ (config.environment || 'stag').slice(0, 4) }}
                </span>
                <span>{{ config.label || config.host }}</span>
              </button>

              <!-- Manage remotes (if SSH configs exist) -->
              <button
                v-if="hasSshConfigs"
                class="flex items-center gap-2 w-full px-3 py-2 text-sm text-left theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors border-t theme-border"
                @click="showTargetDropdown = false; showRemoteServersModal = true"
              >
                <Settings2 class="w-3.5 h-3.5" />
                <span>Manage remotes...</span>
              </button>

              <!-- Add remote (always shown) -->
              <button
                class="flex items-center gap-2 w-full px-3 py-2 text-sm text-left theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors"
                :class="{ 'border-t theme-border': !hasSshConfigs }"
                @click="
                  showTargetDropdown = false;
                  showRemoteServersModal = true
                "
              >
                <Settings2 class="w-3.5 h-3.5" />
                <span>{{ hasSshConfigs ? 'Add remote...' : 'Configure remote...' }}</span>
              </button>
            </div>
          </div>

          <button
            v-if="activeSession?.isExecuting"
            class="btn btn-danger text-sm"
            @click="handleCancel"
          >
            <Square class="w-3.5 h-3.5" />
            Cancel
          </button>
          <button
            v-else
            class="btn text-sm"
            :class="isRemote ? 'bg-orange-500 hover:bg-orange-600 text-white' : 'btn-success'"
            @click="handleExecute"
            :disabled="!activeSession?.code.trim()"
          >
            <Play class="w-3.5 h-3.5" />
            Run
          </button>
        </template>
      </div>
    </div>

    <!-- File Tabs (shown when files are open) -->
    <FileTabs />
    <NoticeBar scope="editor" />

    <!-- Split Pane Editor -->
    <div
      v-if="activeSession || isFileEditMode"
      ref="containerRef"
      class="flex-1 flex flex-col overflow-hidden relative"
      :class="{
        'select-none':
          isResizing || isResizingAI || isResizingData || isResizingEvents || isResizingDatabase
      }"
    >
      <!-- Horizontal Panels (Editor + Output + Data + Events) -->
      <div
        class="flex overflow-hidden"
        :style="{ height: databaseStore.isOpen ? `${100 - databasePanelHeight}%` : '100%' }"
      >
        <!-- Code Editor Pane -->
        <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${codeWidth}%` }">
          <div class="h-full flex flex-col min-h-0 theme-bg-secondary">
            <div
              class="flex items-center justify-between theme-bg-primary border-b theme-border flex-shrink-0"
              :class="isFileEditMode ? '' : 'px-3 py-1.5'"
            >
              <!-- Left: Code/File label -->
              <template v-if="isFileEditMode">
                <div class="flex items-center flex-1">
                  <button
                    class="text-xs font-medium px-4 py-1.5 theme-accent-bg hover:brightness-110 transition-all self-stretch"
                    style="color: var(--accent-text)"
                    @click="handleBackToTinker"
                    title="Back to Tinker"
                  >
                    ← Tinker
                  </button>
                  <div class="flex items-center gap-2 px-3">
                    <span class="text-xs font-medium theme-text-primary">{{
                      activeOpenFile?.name
                    }}</span>
                    <span v-if="activeOpenFile?.isDirty" class="text-amber-400 text-xs">●</span>
                  </div>
                </div>
              </template>
              <span v-else class="text-xs font-medium theme-text-muted uppercase tracking-wider"
                >Code</span
              >

              <!-- Center: Capture settings and AI buttons -->
              <div class="flex items-center gap-2">
                <!-- Capture button (only for Tinker mode) -->
                <button
                  v-if="!isFileEditMode"
                  class="flex items-center gap-1.5 px-2 py-1 text-[11px] uppercase tracking-wide rounded transition-colors theme-text-muted hover:theme-text-primary hover:theme-bg-hover"
                  @click="showCaptureSettings = true"
                  title="Configure what data to capture"
                >
                  <Settings2 class="w-4 h-4" />
                  <span>Capture</span>
                  <span
                    v-if="enabledCaptureCount > 0"
                    class="text-[9px] px-1 py-0.5 rounded theme-bg-tertiary"
                  >
                    {{ enabledCaptureCount }}/4
                  </span>
                </button>

                <!-- Database button -->
                <button
                  class="flex items-center gap-1.5 px-2 py-1 text-[11px] uppercase tracking-wide rounded transition-colors"
                  :class="
                    databaseStore.isOpen
                      ? 'bg-purple-500/20 text-purple-400 hover:bg-purple-500/30'
                      : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
                  "
                  @click="databaseStore.togglePanel()"
                  title="Toggle database viewer"
                >
                  <Database class="w-4 h-4" />
                  <span>Database</span>
                </button>

                <!-- AI Assistant button -->
                <button
                  class="flex items-center gap-1.5 px-2 py-1 text-[11px] uppercase tracking-wide rounded transition-colors"
                  :class="
                    showAIAssistant
                      ? 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30'
                      : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
                  "
                  @click="toggleAIAssistant"
                  title="Toggle AI Assistant"
                >
                  <Sparkles class="w-4 h-4" />
                  <span>AI</span>
                </button>
              </div>

              <!-- Right: Format + History buttons (Tinker mode) or Save button (File mode) -->
              <div class="flex items-center gap-1.5">
                <template v-if="isFileEditMode">
                  <button
                    class="text-xs px-2 py-1 rounded transition-colors"
                    :class="
                      activeOpenFile?.isDirty
                        ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                        : 'theme-text-muted'
                    "
                    :disabled="!activeOpenFile?.isDirty"
                    @click="handleFileSave"
                    title="Save file (Cmd+S)"
                  >
                    Save
                  </button>
                </template>
                <template v-else>
                  <button
                    class="w-6 h-6 flex items-center justify-center rounded transition-colors"
                    :class="
                      isFormatting
                        ? 'bg-violet-500/20 text-violet-400'
                        : formatError
                          ? 'bg-red-500/20 text-red-400'
                          : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
                    "
                    :disabled="isFormatting || !activeSession?.code?.trim()"
                    @click="handleFormatCode"
                    :title="formatError || 'Format/beautify code'"
                  >
                    <Loader2 v-if="isFormatting" class="w-3.5 h-3.5 animate-spin" />
                    <WandSparkles v-else class="w-3.5 h-3.5" />
                  </button>
                  <button
                    class="w-6 h-6 flex items-center justify-center rounded transition-colors relative"
                    :class="
                      historyStore.isModalOpen
                        ? 'bg-amber-500/20 text-amber-400 hover:bg-amber-500/30'
                        : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
                    "
                    @click="historyStore.toggleModal"
                    title="View run history"
                  >
                    <History class="w-3.5 h-3.5" />
                    <span
                      v-if="historyStore.entries.length > 0"
                      class="absolute -top-1 -right-1 w-3.5 h-3.5 flex items-center justify-center text-[9px] font-bold rounded-full bg-amber-500 text-black"
                    >
                      {{ historyStore.entries.length }}
                    </span>
                  </button>
                </template>
              </div>
            </div>
            <div class="flex-1 min-h-0 overflow-hidden flex flex-col">
              <!-- Another program wrote this file while the tab had unsaved edits -->
              <div
                v-if="isFileEditMode && activeOpenFile?.changedOnDisk"
                class="flex items-center gap-3 px-3 py-1.5 text-xs border-b theme-border bg-orange-500/10"
              >
                <AlertTriangle class="w-3.5 h-3.5 text-orange-400" />
                <span class="theme-text-primary">Changed on disk</span>
                <button class="underline theme-text-secondary hover:theme-text-primary" @click="fileStore.reloadFromDisk(activeOpenFile.id)">Reload</button>
                <button class="underline theme-text-secondary hover:theme-text-primary" @click="fileStore.keepLocalChanges(activeOpenFile.id)">Keep mine</button>
              </div>
              <div class="flex-1 min-h-0">
              <!-- File Editor (when file is active) -->
              <CodeEditor
                v-if="isFileEditMode && activeOpenFile"
                key="file-editor"
                :model-value="activeOpenFile.content"
                :language="activeOpenFile.language"
                :disabled="activeOpenFile.readOnly"
                @update:model-value="handleFileContentChange"
                @save="handleFileSave"
                @open-file-search="emit('openFileSearch')"
                @focus-output="previousFileId = fileStore.activeFileId; handleBackToTinker(); outputPanelRef?.focus()"
                @show-shortcuts="showInfo = true"
                @clear-output="handleClearOutput"
                @clear-all-panels="handleClearAllPanels"
                @auto-layout="optimizePanels"
              />
              <!-- Tinker Editor (default) -->
              <CodeEditor
                v-else-if="activeSession"
                ref="codeEditorRef"
                key="tinker-editor"
                :model-value="activeSession.code"
                @update:model-value="handleCodeChange"
                @execute="handleExecute"
                @open-file-search="emit('openFileSearch')"
                @focus-output="outputPanelRef?.focus()"
                @focus-editor="previousFileId && fileStore.setActiveFile(previousFileId)"
                @show-shortcuts="showInfo = true"
                @clear-output="handleClearOutput"
                @clear-all-panels="handleClearAllPanels"
                @auto-layout="optimizePanels"
              />
              </div>
            </div>
          </div>
        </div>

        <!-- Resize Handle (Code ↔ AI/Output) -->
        <div
          class="w-1 theme-border-bg hover:bg-amber-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
          @mousedown="startResize"
        >
          <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-amber-400/20"></div>
        </div>

        <!-- AI Assistant Panel (between code and output) -->
        <template v-if="showAIAssistant">
          <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${aiPanelWidth}%` }">
            <AIAssistantPanel :show="showAIAssistant" @close="showAIAssistant = false" />
          </div>

          <!-- Resize Handle (AI ↔ Output) -->
          <div
            class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeAI"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
          </div>
        </template>

        <!-- Output Pane -->
        <div class="h-full overflow-hidden flex-1 min-w-0">
          <OutputPanel
            ref="outputPanelRef"
            :result="activeSession?.result ?? null"
            :is-executing="activeSession?.isExecuting ?? false"
            :started-at="activeSession?.startedAt ?? null"
            @cancel="handleCancel"
          />
        </div>

        <!-- Data Panel (SQL + HTTP) -->
        <Transition name="slide" @before-enter="onBeforeEnterData" @after-enter="onAfterEnterData">
          <template v-if="showData">
            <!-- Data Panel Resize Handle -->
            <div
              class="w-1 theme-border-bg hover:bg-blue-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
              @mousedown="startResizeData"
            >
              <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-blue-400/20"></div>
            </div>
          </template>
        </Transition>
        <Transition name="slide" @before-enter="onBeforeEnterData" @after-enter="onAfterEnterData">
          <div
            v-if="showData"
            class="h-full overflow-hidden flex-shrink-0"
            :style="{ width: `${dataPanelWidth}%` }"
          >
            <DataPanel :queries="activeSession?.sqlQueries || []" @close="handleCloseDataPanel" />
          </div>
        </Transition>

        <!-- Events Panel (Debugger + Pail) -->
        <Transition
          name="slide"
          @before-enter="onBeforeEnterEvents"
          @after-enter="onAfterEnterEvents"
        >
          <template v-if="showEvents">
            <!-- Events Panel Resize Handle -->
            <div
              class="w-1 theme-border-bg hover:bg-emerald-400 cursor-col-resize flex-shrink-0 transition-colors relative group"
              @mousedown="startResizeEvents"
            >
              <div class="absolute inset-y-0 -left-1 -right-1 group-hover:bg-emerald-400/20"></div>
            </div>
          </template>
        </Transition>
        <Transition
          name="slide"
          @before-enter="onBeforeEnterEvents"
          @after-enter="onAfterEnterEvents"
        >
          <div
            v-if="showEvents"
            class="h-full overflow-hidden flex-shrink-0"
            :style="{ width: `${eventsPanelWidth}%` }"
          >
            <EventsPanel @close="handleCloseEventsPanel" />
          </div>
        </Transition>
      </div>

      <!-- Database Panel Resize Handle -->
      <div
        v-if="databaseStore.isOpen"
        class="h-1 theme-border-bg hover:bg-purple-400 cursor-row-resize flex-shrink-0 transition-colors relative group"
        @mousedown="startResizeDatabase"
      >
        <div class="absolute inset-x-0 -top-1 -bottom-1 group-hover:bg-purple-400/20"></div>
      </div>

      <!-- Database Panel -->
      <Transition name="slide-up">
        <div
          v-if="databaseStore.isOpen"
          class="overflow-hidden flex-shrink-0"
          :style="{ height: `${databasePanelHeight}%` }"
        >
          <DatabasePanel @close="databaseStore.closePanel()" />
        </div>
      </Transition>
    </div>

    <!-- Empty State -->
    <div v-else class="flex-1 flex items-center justify-center theme-text-muted">
      <p>Select a project to start coding</p>
    </div>

    <!-- History Modal -->
    <HistoryModal />
    <DebuggerInstallModal />

    <!-- Capture Settings Modal -->
    <CaptureSettingsModal
      :show="showCaptureSettings"
      @close="showCaptureSettings = false"
      @toggle-debugger="handleToggleDebugger"
      @toggle-pail="handleTogglePail"
    />

    <!-- Info Modal -->
    <InfoModal :show="showInfo" @close="showInfo = false" />

    <!-- Remote Servers Modal (from execution target dropdown) -->
    <RemoteServersModal
      :show="showRemoteServersModal"
      :project="projectStore.activeProject"
      @close="showRemoteServersModal = false"
    />

    <!-- Remote Confirmation Dialog -->
    <Teleport to="body">
      <Transition name="fade">
        <div
          v-if="showRemoteConfirmDialog"
          class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          @click.self="cancelRemoteSwitch"
        >
          <div
            class="theme-bg-secondary border border-orange-500/30 rounded-lg shadow-2xl w-full max-w-sm overflow-hidden"
          >
            <div class="px-4 py-3 border-b border-orange-500/20 bg-orange-500/5">
              <div class="flex items-center gap-2">
                <Globe class="w-4 h-4 text-orange-400" />
                <span class="text-sm font-medium text-orange-400">Switch to Remote</span>
              </div>
            </div>
            <div class="p-4">
              <p class="text-sm theme-text-primary">
                You're about to run commands on
                <span class="font-semibold text-orange-400">
                  {{ pendingRemoteConfig?.label || 'Remote' }}
                </span>
                <span class="theme-text-muted">
                  ({{ pendingRemoteConfig?.user }}@{{ pendingRemoteConfig?.host }})
                </span>
              </p>
              <p class="text-xs theme-text-muted mt-2">
                Commands will execute against the remote server's data.
              </p>
            </div>
            <div class="flex justify-end gap-2 px-4 py-3 border-t theme-border">
              <button
                class="px-4 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
                @click="cancelRemoteSwitch"
              >
                Cancel
              </button>
              <button
                class="px-4 py-1.5 text-sm font-medium rounded bg-orange-500 hover:bg-orange-600 text-white transition-colors"
                @click="confirmRemoteSwitch"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
/* Loading overlay fade transition */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-enter-active {
  transition:
    transform 0.4s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.4s cubic-bezier(0.16, 1, 0.3, 1);
  will-change: transform, opacity;
}

.slide-leave-active {
  transition:
    transform 0.2s ease-out,
    opacity 0.2s ease-out;
}

.slide-enter-from {
  transform: translateX(40%);
  opacity: 0;
}

.slide-leave-to {
  transform: translateX(100%);
  opacity: 0;
}

.slide-right-enter-active {
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.slide-right-leave-active {
  transition: transform 0.2s ease-out;
}

.slide-right-enter-from,
.slide-right-leave-to {
  transform: translateX(100%);
}

.slide-up-enter-active {
  transition:
    transform 0.3s cubic-bezier(0.16, 1, 0.3, 1),
    opacity 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}

.slide-up-leave-active {
  transition:
    transform 0.2s ease-out,
    opacity 0.2s ease-out;
}

.slide-up-enter-from {
  transform: translateY(100%);
  opacity: 0;
}

.slide-up-leave-to {
  transform: translateY(100%);
  opacity: 0;
}
</style>

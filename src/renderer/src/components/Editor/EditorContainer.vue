<script setup lang="ts">
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { nameFromSlug, stripOpenTag, withDefaults } from '@shared/snippets'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useFileStore } from '../../stores/fileStore'
import { useTinker } from '../../composables/useTinker'
import CodeEditor, { type RunMarker } from './CodeEditor.vue'
import type { SnippetRef } from '@shared/types'
import { originLines } from '@renderer/utils/hoverTrace'
import Mosaic from '../Mosaic/Mosaic.vue'
import DebuggerInstallModal from './DebuggerInstallModal.vue'
import CaptureSettingsModal from './CaptureSettingsModal.vue'
import InfoModal from '../UI/InfoModal.vue'
import { useExecutionTarget } from '../../composables/useExecutionTarget'
import AssistantPanel from '../Assistant/AssistantPanel.vue'
import FileTabs from '../Tabs/FileTabs.vue'
import DatabasePanel from '../Database/DatabasePanel.vue'
import RunCodeModal from '../Assistant/RunCodeModal.vue'
import SaveSnippetPopover from './SaveSnippetPopover.vue'
import {
  Play,
  Square,
  Loader2,
  Settings2,
  Sparkles,
  Database,
  WandSparkles,
  AlertTriangle
} from 'lucide-vue-next'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useDebugger } from '../../composables/useDebugger'
import { usePailStore } from '../../stores/pailStore'
import { usePail } from '../../composables/usePail'
import { useHttpStore } from '../../stores/httpStore'
import { useHistoryStore } from '../../stores/historyStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useUIStore } from '../../stores/uiStore'
import { useAIStore } from '../../stores/aiStore'
import { useAI } from '../../composables/useAI'
import { formatPhpCode } from '../../utils/phpFormatter'
import NoticeBar from '../UI/NoticeBar.vue'
import { notify } from '../../stores/noticeStore'

const emit = defineEmits<{
  (e: 'openFileSearch'): void
  (e: 'openCommandPalette'): void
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
const { isEnabled: isAIEnabled, isConfigured: isAIConfigured, insertCode: insertAtCursor } = useAI()

// Computed for file editing mode
const isFileEditMode = computed(() => !!fileStore.activeFileId)
const activeOpenFile = computed(() => fileStore.activeFile)
// A snippet tab: where it lives, and Run / Insert in its header
const activeSnippet = computed(() => activeOpenFile.value?.snippet ?? null)
const snippetWhere = computed(() => {
  const s = activeSnippet.value
  if (!s) return ''
  const folder = s.folder ? `${nameFromSlug(s.folder)} · ` : ''
  return `Snippet · ${folder}${s.scope === 'project' ? 'this project' : 'everywhere'}`
})
const { toggleServer } = useDebugger()
const { toggle: togglePail } = usePail(() => projectPath.value)

const projectPath = computed(() => projectStore.activeProject?.path || '')
const { execute, cancel, clearOutput } = useTinker()

// Environment badge

// Execution target dropdown
const { isRemote, activeSshConfig } = useExecutionTarget()

// Info modal
const showInfo = ref(false)

// Capture settings modal
const showCaptureSettings = ref(false)

// AI Assistant panel: the store owns whether the column shows, so an Ask in a panel can open it
const aiStore = useAIStore()
const showAIAssistant = computed({
  get: () => aiStore.showPanel,
  set: (open: boolean) => (open ? aiStore.openPanel() : aiStore.closePanel())
})

// Docked in the drawer, the assistant is out of sight while the drawer is closed or collapsed
const dockedOutOfSight = computed(
  () =>
    databaseStore.assistantDock === 'drawer' &&
    databaseStore.view !== 'open' &&
    databaseStore.view !== 'expanded'
)

// The AI button, ⌘J and the palette: open with the composer ready to type into, or close. One
// that is open but out of sight is revealed instead of closed
function toggleAIAssistant() {
  // If AI is not enabled or not configured, open settings instead
  if (!isAIEnabled.value || !isAIConfigured.value) {
    settingsStore.openModal('ai')
    return
  }
  if (aiStore.showPanel && !dockedOutOfSight.value) {
    aiStore.closePanel()
    return
  }
  aiStore.openPanel()
  revealDockedAssistant()
  aiStore.requestFocus()
}
function revealDockedAssistant() {
  if (databaseStore.assistantDock !== 'drawer') return
  if (databaseStore.view === 'closed') databaseStore.openPanel()
  if (databaseStore.view === 'collapsed') databaseStore.setView('open')
}
const toggleAssistant = toggleAIAssistant
// A card that waits for an answer must be seen
watch(
  () => aiStore.toolRequests.length,
  (n, before) => {
    if (n > before && aiStore.showPanel && dockedOutOfSight.value) revealDockedAssistant()
  }
)
function askAssistant() {
  if (!aiStore.showPanel) toggleAIAssistant()
  if (aiStore.showPanel) {
    revealDockedAssistant()
    aiStore.requestFocus()
  }
}

// Loading overlay for project transitions
const isLoadingProject = ref(false)

async function checkDebuggerInstallation() {
  if (projectPath.value) {
    const hasDebugger = await window.electronAPI.checkDebuggerInstalled(projectPath.value)
    debuggerStore.setInstalled(hasDebugger)
    // Auto-enable Debugger listening if package is installed
    debuggerStore.setListening(hasDebugger)
  }
}

// Check the debugger packages when the project changes
watch(projectPath, () => checkDebuggerInstallation(), { immediate: true })

// Resizable split pane - all values in percentages
// Default: Code 45%, the mosaic takes the rest (it holds Output and the four capture panels)
const codeWidth = ref(45)
const aiPanelWidth = ref(25)
const isResizing = ref(false)
const isResizingAI = ref(false)
const isResizingDatabase = ref(false)
// The drawer's share of the column: the header only when collapsed, everything when expanded
const drawerHeight = computed(() => {
  switch (databaseStore.view) {
    case 'collapsed':
      return 0
    case 'expanded':
      return 100
    default:
      return databaseStore.height
  }
})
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

// Count enabled capture options
const enabledCaptureCount = computed(() => {
  let count = 0
  if (activeSession.value?.captureSql) count++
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
  const maxCodeWidth = 100 - MIN_PANEL_WIDTH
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
  const maxFromLayout = 100 - codeWidth.value - MIN_PANEL_WIDTH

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
  databaseStore.setHeight(100 - posFromTop)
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

  // Cap side panels at their max widths, enforce min widths
  if (showAIAssistant.value) {
    aiPanelWidth.value = Math.max(MIN_PANEL_WIDTH, Math.min(aiPanelWidth.value, maxAIPanelPercent))
  }

  // Calculate remaining space
  const aiWidth = showAIAssistant.value ? aiPanelWidth.value : 0
  const remaining = 100 - aiWidth

  // 45% code, 55% mosaic (the mosaic is flex-1 so automatic): two columns from 1440 px up
  codeWidth.value = remaining * 0.45
}

// What the Auto Layout button, its menu item and shortcut do: size the columns and put the mosaic
// back to its defaults. optimizePanels() alone also runs on project load, window resize and the AI
// toggle, where the user's saved panel layout must survive.
function autoLayout() {
  optimizePanels()
  if (projectStore.activeProject) mosaicStore.reset(projectStore.activeProject.id)
}

const activeSession = computed(() => sessionStore.activeSession)
// The lines the last run reported on, for the editor's hover trail (none while editing a file)
const hoverOriginLines = computed(() =>
  isFileEditMode.value || (activeSession.value?.result?.source.kind ?? 'user') !== 'user'
    ? []
    : originLines(
        activeSession.value?.result ?? null,
        // a divider is no dump: hovering its line would light nothing
        debuggerStore.filteredEvents.filter((e) => e.type !== 'separator').map((e) => e.line)
      )
)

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

async function handleFormatCode() {
  if (!projectStore.activeProject || !activeSession.value?.code?.trim()) return

  isFormatting.value = true

  try {
    const result = await formatPhpCode(activeSession.value.code)
    if (result.success) {
      sessionStore.updateCode(projectStore.activeProject.id, result.code)
    } else {
      notify({
        kind: 'error',
        scope: 'editor',
        message: `Could not format: ${result.error || 'Format failed'}`
      })
    }
  } catch (err) {
    notify({ kind: 'error', scope: 'editor', message: 'Could not format: unexpected error' })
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
  // the capture column waits for its next row again
  mosaicStore.forgetCaptures()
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

// A snippet into the Tinker editor, its fields ready to Tab through; plain code when the editor
// cannot take a snippet insert yet
async function insertSnippet(code: string): Promise<void> {
  const text = stripOpenTag(code)
  if (isFileEditMode.value) fileStore.clearActiveFile()
  await nextTick()
  if (!codeEditorRef.value?.insertSnippet(text)) insertCode(withDefaults(text))
}

// ⌘S saves a file tab or a snippet tab, nothing else: the Tinker editor is not a file.
// Save as snippet is its header button: the selection, or the whole code when nothing is selected
const snippetDraft = ref<string | null>(null)
const saveSnippetButton = ref<HTMLElement | null>(null)
async function saveShortcut(): Promise<void> {
  if (fileStore.activeFileId) await fileStore.saveFile(fileStore.activeFileId)
}
function saveCodeAsSnippet(): void {
  saveAsSnippet(codeEditorRef.value?.selectedText() || activeSession.value?.code || '')
}
function saveAsSnippet(code: string): void {
  if (code.trim()) snippetDraft.value = code
}

// A snippet from the sidebar: opened as its tab, then run with its defaults
async function runSnippet(ref: SnippetRef): Promise<void> {
  await fileStore.openSnippet(ref)
  await nextTick()
  await runActiveSnippet()
}

// Snippet code run straight from the palette (⌘↵), every field at its default
async function runSnippetCode(code: string, name: string): Promise<void> {
  const projectId = projectStore.activeProject?.id
  if (!projectId) return
  if (isFileEditMode.value) fileStore.clearActiveFile()
  const ran = withDefaults(stripOpenTag(code))
  await execute(projectId, { code: ran, source: { kind: 'snippet', name, code: ran } })
}

// The open snippet tab, run with every field at its default
async function runActiveSnippet(): Promise<void> {
  const file = activeOpenFile.value
  const projectId = projectStore.activeProject?.id
  if (!file?.snippet || !projectId) return
  const code = withDefaults(stripOpenTag(file.content))
  await execute(projectId, { code, source: { kind: 'snippet', name: file.name, code } })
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

// ⌘⇧O from a file tab: remember the file, go back to the Tinker code, focus the output
function focusOutputFromFile() {
  previousFileId.value = fileStore.activeFileId
  handleBackToTinker()
  mosaicRef.value?.focusOutput()
}

// Listen for menu execute command (Cmd+R)
let unsubscribeExecute: (() => void) | null = null
let unsubscribeShowShortcuts: (() => void) | null = null
let unsubscribeCloseTab: (() => void) | null = null
let unsubscribeNextTab: (() => void) | null = null
let unsubscribePrevTab: (() => void) | null = null
let unsubscribeFocusEditor: (() => void) | null = null
let unsubscribeFocusOutput: (() => void) | null = null
let unsubscribeDatabaseMenu: (() => void) | null = null
let unsubscribeAssistantMenu: (() => void) | null = null
const databasePanelRef = ref<InstanceType<typeof DatabasePanel> | null>(null)
let unsubscribeClearOutput: (() => void) | null = null
let unsubscribeClearAllPanels: (() => void) | null = null
let unsubscribeAutoLayout: (() => void) | null = null

// Refs for focus management
const codeEditorRef = ref<InstanceType<typeof CodeEditor> | null>(null)
const mosaicRef = ref<InstanceType<typeof Mosaic> | null>(null)
const mosaicStore = useMosaicStore()
const uiStore = useUIStore()

// `line N` chips and warning rows land in the editor — or, for an assistant run, in its code modal:
// the editor holds the user's code, not what ran
watch(
  () => mosaicStore.trace,
  async (trace) => {
    if (trace?.target.kind !== 'line') return
    const line = trace.target.line
    const source = activeSession.value?.result?.source
    if (source?.kind === 'assistant') {
      aiStore.showRunCode(source.code, source.model, line)
      return
    }
    if (source?.kind === 'snippet') {
      aiStore.showRunCode(source.code, source.name, line)
      return
    }
    // The ref points at the Tinker editor only; a file tab has to give way first
    if (isFileEditMode.value) {
      handleBackToTinker()
      await nextTick()
    }
    codeEditorRef.value?.revealLine(line)
  }
)

// Insert from an answer lands at the editor's cursor, replacing a selection; a file tab gives way first
watch(
  () => uiStore.insertRequest,
  async (request) => {
    if (!request) return
    uiStore.clearInsert()
    if (isFileEditMode.value) {
      handleBackToTinker()
      await nextTick()
    }
    // A freshly mounted editor may not have its Monaco yet: then the session takes the code
    const taken =
      request.mode === 'all'
        ? codeEditorRef.value?.replaceText(request.code)
        : codeEditorRef.value?.insertText(request.code)
    if (!taken && projectStore.activeProject) {
      sessionStore.updateCode(
        projectStore.activeProject.id,
        request.mode === 'all' ? request.code : (activeSession.value?.code ?? '') + request.code
      )
    }
  }
)

// Mark the lines the last run failed or warned on; the editor clears them on the next edit
watch(
  () => activeSession.value?.result,
  (result) => {
    const editor = codeEditorRef.value
    if (!editor || isFileEditMode.value) return
    // Only the editor's own run marks its lines; an assistant's or a snippet's ran other code
    if (!result || result.source.kind !== 'user') return editor.setRunMarkers([])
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

// While focus is inside the drawer, the tab keys act on its tabs
const drawerHasFocus = () => !!document.activeElement?.closest('[data-test="database-panel"]')
function cycleDrawerTab(delta: 1 | -1) {
  const tabs = databaseStore.tabs
  if (tabs.length <= 1) return
  const current = tabs.findIndex((t) => t.id === databaseStore.activeTabId)
  databaseStore.activateTab(tabs[(current + delta + tabs.length) % tabs.length].id)
}

// Close active tab (Cmd+W)
async function handleCloseTab() {
  if (drawerHasFocus()) {
    if (databaseStore.activeTabId) await databaseStore.closeTab(databaseStore.activeTabId)
    // The closed tab's content held the focus: keep it in the drawer for the next ⌘W
    await nextTick()
    if (document.activeElement === document.body) {
      document.querySelector<HTMLElement>('[data-test="database-panel"]')?.focus()
    }
    return
  }
  if (fileStore.activeFileId) {
    await fileStore.requestCloseFile(fileStore.activeFileId)
  }
}

// Navigate to next tab (Ctrl+Tab)
function handleNextTab() {
  if (drawerHasFocus()) return cycleDrawerTab(1)
  const files = fileStore.openFiles
  if (files.length <= 1) return

  const currentIndex = files.findIndex((f) => f.id === fileStore.activeFileId)
  const nextIndex = (currentIndex + 1) % files.length
  fileStore.setActiveFile(files[nextIndex].id)
}

// Navigate to previous tab (Ctrl+Shift+Tab)
function handlePrevTab() {
  if (drawerHasFocus()) return cycleDrawerTab(-1)
  const files = fileStore.openFiles
  if (files.length <= 1) return

  const currentIndex = files.findIndex((f) => f.id === fileStore.activeFileId)
  const prevIndex = (currentIndex - 1 + files.length) % files.length
  fileStore.setActiveFile(files[prevIndex].id)
}

onMounted(() => {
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
  unsubscribeDatabaseMenu = window.electronAPI.onMenuDatabase((action) => {
    if (action === 'toggle') return databaseStore.togglePanel()
    databaseStore.openPanel()
    if (action === 'newSql') databaseStore.openSql()
    else nextTick(() => databasePanelRef.value?.focusFilter())
  })
  unsubscribeAssistantMenu = window.electronAPI.onMenuAssistant(() => toggleAssistant())
  unsubscribeFocusOutput = window.electronAPI.onMenuFocusOutput(() => {
    // Save current file before switching to tinker
    if (isFileEditMode.value && fileStore.activeFileId) {
      previousFileId.value = fileStore.activeFileId
      handleBackToTinker()
    }
    mosaicRef.value?.focusOutput()
  })
  unsubscribeClearOutput = window.electronAPI.onMenuClearOutput(() => {
    handleClearOutput()
  })
  unsubscribeClearAllPanels = window.electronAPI.onMenuClearAllPanels(() => {
    handleClearAllPanels()
  })
  unsubscribeAutoLayout = window.electronAPI.onMenuAutoLayout(() => {
    autoLayout()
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
  unsubscribeAssistantMenu?.()
  unsubscribeDatabaseMenu?.()
  unsubscribeClearOutput?.()
  unsubscribeClearAllPanels?.()
  unsubscribeAutoLayout?.()
  window.removeEventListener('resize', handleWindowResize)
})

defineExpose({
  insertSnippet,
  saveShortcut,
  saveAsSnippet,
  runSnippet,
  runSnippetCode,
  insertCode,
  autoLayout,
  clearOutput: handleClearOutput,
  clearAllPanels: handleClearAllPanels,
  showShortcuts: () => (showInfo.value = true),
  toggleAssistant,
  askAssistant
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

    <!-- File Tabs (shown when files are open) -->
    <FileTabs />
    <NoticeBar scope="editor" />

    <!-- Split Pane Editor -->
    <div
      v-if="activeSession || isFileEditMode"
      ref="containerRef"
      class="flex-1 flex flex-col overflow-hidden relative"
      :class="{
        'select-none': isResizing || isResizingAI || isResizingDatabase
      }"
    >
      <!-- Horizontal Panels (Editor + Output + Data + Events) -->
      <div
        class="flex overflow-hidden"
        :style="{
          height:
            databaseStore.view === 'collapsed'
              ? 'calc(100% - var(--panel-header))'
              : databaseStore.isOpen
                ? `${100 - drawerHeight}%`
                : '100%'
        }"
      >
        <!-- Code Editor Pane -->
        <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${codeWidth}%` }">
          <div class="h-full flex flex-col min-h-0 theme-bg-primary">
            <div
              data-ring-inset
              class="flex h-[var(--panel-header)] items-center justify-between theme-bg-secondary border-b theme-border flex-shrink-0"
              :class="isFileEditMode ? '' : 'px-3'"
            >
              <!-- Left: Code/File label -->
              <template v-if="isFileEditMode">
                <div class="flex items-center flex-1">
                  <button
                    class="btn-primary text-xs font-medium px-4 self-stretch"
                    @click="handleBackToTinker"
                    title="Back to Tinker"
                  >
                    ← Tinker
                  </button>
                  <div class="flex items-center gap-2 px-3">
                    <span class="text-xs font-medium theme-text-primary">{{
                      activeOpenFile?.name
                    }}</span>
                    <span v-if="activeOpenFile?.isDirty" class="theme-warn text-xs">●</span>
                  </div>
                </div>
              </template>
              <span
                v-else
                class="text-[10px] font-medium theme-text-secondary uppercase tracking-[.1em]"
                >Code</span
              >

              <!-- Center: Capture settings and AI buttons -->
              <div class="flex items-center gap-2">
                <!-- Capture button (only for Tinker mode) -->
                <button
                  v-if="!isFileEditMode"
                  class="btn-quiet flex h-[22px] items-center gap-1.5 px-2 text-[11px] uppercase tracking-wide rounded"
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
                  class="btn-toggle flex h-[22px] items-center gap-1.5 px-2 text-[11px] uppercase tracking-wide rounded"
                  :aria-pressed="databaseStore.isOpen"
                  @click="databaseStore.togglePanel()"
                  title="Toggle database viewer"
                >
                  <Database class="w-4 h-4" :class="databaseStore.isOpen ? 'theme-query' : ''" />
                  <span>Database</span>
                </button>

                <!-- AI Assistant button -->
                <button
                  class="btn-toggle flex h-[22px] items-center gap-1.5 px-2 text-[11px] uppercase tracking-wide rounded"
                  :aria-pressed="showAIAssistant"
                  data-test="ai-toggle"
                  @click="toggleAIAssistant"
                  title="Toggle AI Assistant"
                >
                  <Sparkles class="w-4 h-4" :class="showAIAssistant ? 'theme-info' : ''" />
                  <span>AI</span>
                </button>
              </div>

              <!-- Right: Format, then Run (Tinker mode) or Save (file mode) -->
              <div class="flex items-center gap-1">
                <template v-if="isFileEditMode">
                  <span
                    v-if="activeSnippet"
                    data-test="snippet-where"
                    class="mr-1 truncate text-[11px] theme-text-muted"
                    >{{ snippetWhere }}</span
                  >
                  <button
                    data-test="save"
                    class="btn-primary h-[22px] rounded-[5px] px-2.5 text-[11px] font-semibold"
                    :disabled="!activeOpenFile?.isDirty"
                    @click="handleFileSave"
                    title="Save file ⌘S"
                  >
                    Save <span class="font-mono text-[10px] font-normal opacity-70">⌘S</span>
                  </button>
                  <template v-if="activeSnippet">
                    <button
                      data-test="snippet-insert"
                      class="btn-quiet h-[22px] rounded-[5px] px-2 text-[11px]"
                      @click="insertSnippet(activeOpenFile?.content ?? '')"
                    >
                      Insert into Untitled 1
                    </button>
                    <span class="mx-1 h-3.5 w-px theme-border-bg"></span>
                    <button
                      data-test="run"
                      class="btn-primary flex h-[22px] items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold"
                      :disabled="activeSession?.isExecuting || !activeOpenFile?.content.trim()"
                      title="Run with every field at its default"
                      @click="runActiveSnippet"
                    >
                      <Play class="h-2.5 w-2.5" />Run
                    </button>
                  </template>
                </template>
                <template v-else>
                  <button
                    v-if="activeSession?.code?.trim()"
                    ref="saveSnippetButton"
                    data-test="save-as-snippet"
                    class="btn-quiet flex h-[22px] items-center gap-1.5 rounded-[5px] px-2 text-[11px]"
                    :title="
                      uiStore.selection
                        ? 'Save the selection as a snippet'
                        : 'Save the code as a snippet'
                    "
                    @click="saveCodeAsSnippet"
                  >
                    Save as snippet
                  </button>
                  <button
                    class="btn-icon w-6 h-6 flex items-center justify-center rounded"
                    :class="isFormatting ? 'theme-query-soft theme-query' : ''"
                    :disabled="isFormatting || !activeSession?.code?.trim()"
                    @click="handleFormatCode"
                    title="Format/beautify code"
                  >
                    <Loader2 v-if="isFormatting" class="w-3.5 h-3.5 animate-spin" />
                    <WandSparkles v-else class="w-3.5 h-3.5" />
                  </button>
                  <span class="mx-1 h-3.5 w-px theme-border-bg"></span>
                  <button
                    v-if="activeSession?.isExecuting"
                    data-test="cancel"
                    class="btn-danger flex h-[22px] items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold"
                    @click="handleCancel"
                    title="Cancel the run"
                  >
                    <Square class="h-2.5 w-2.5" />Cancel
                  </button>
                  <!-- remote: the warning tone says where it runs -->
                  <button
                    v-else-if="isRemote"
                    data-test="run"
                    data-tone="warn"
                    class="btn-secondary flex h-[22px] items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold"
                    :disabled="!activeSession?.code.trim()"
                    @click="handleExecute"
                    :title="`Run on ${activeSshConfig?.label || 'the remote'} ⌘↵`"
                  >
                    <Play class="h-2.5 w-2.5" />Run
                    <span class="font-mono text-[10px] font-normal opacity-70">⌘↵</span>
                  </button>
                  <button
                    v-else
                    data-test="run"
                    class="btn-primary flex h-[22px] items-center gap-1.5 rounded-[5px] px-2.5 text-[11px] font-semibold"
                    :disabled="!activeSession?.code.trim()"
                    @click="handleExecute"
                    title="Run ⌘↵"
                  >
                    <Play class="h-2.5 w-2.5" />Run
                    <span class="font-mono text-[10px] font-normal opacity-70">⌘↵</span>
                  </button>
                </template>
              </div>
            </div>
            <div class="flex-1 min-h-0 overflow-hidden flex flex-col">
              <!-- Another program wrote this file while the tab had unsaved edits -->
              <div
                v-if="isFileEditMode && activeOpenFile?.changedOnDisk"
                class="flex items-center gap-3 px-3 py-1.5 text-xs border-b theme-border theme-warn-soft"
              >
                <AlertTriangle class="w-3.5 h-3.5 theme-warn" />
                <span class="theme-text-primary">Changed on disk</span>
                <button
                  class="btn-quiet underline"
                  @click="fileStore.reloadFromDisk(activeOpenFile.id)"
                >
                  Reload
                </button>
                <button
                  class="btn-quiet underline"
                  @click="fileStore.keepLocalChanges(activeOpenFile.id)"
                >
                  Keep mine
                </button>
              </div>
              <div class="flex-1 min-h-0">
                <!-- File Editor (when file is active) -->
                <CodeEditor
                  v-if="isFileEditMode && activeOpenFile"
                  key="file-editor"
                  :model-value="activeOpenFile.content"
                  :language="activeOpenFile.language"
                  :fields="!!activeSnippet"
                  :disabled="activeOpenFile.readOnly"
                  @update:model-value="handleFileContentChange"
                  @save="saveShortcut"
                  @open-file-search="emit('openFileSearch')"
                  @focus-output="focusOutputFromFile"
                  @show-shortcuts="showInfo = true"
                  @command-palette="emit('openCommandPalette')"
                  @clear-output="handleClearOutput"
                  @clear-all-panels="handleClearAllPanels"
                  @auto-layout="autoLayout"
                />
                <!-- Tinker Editor (default) -->
                <CodeEditor
                  v-else-if="activeSession"
                  ref="codeEditorRef"
                  key="tinker-editor"
                  :publish-selection="true"
                  :fields="true"
                  :model-value="activeSession.code"
                  :origin-lines="hoverOriginLines"
                  @update:model-value="handleCodeChange"
                  @execute="handleExecute"
                  @save="saveShortcut"
                  @open-file-search="emit('openFileSearch')"
                  @focus-output="mosaicRef?.focusOutput()"
                  @focus-editor="previousFileId && fileStore.setActiveFile(previousFileId)"
                  @show-shortcuts="showInfo = true"
                  @command-palette="emit('openCommandPalette')"
                  @clear-output="handleClearOutput"
                  @clear-all-panels="handleClearAllPanels"
                  @auto-layout="autoLayout"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Resize Handle (Code ↔ AI/Output) -->
        <div
          class="w-1 theme-border-bg hover:theme-accent-bg cursor-col-resize flex-shrink-0 transition-colors relative group"
          @mousedown="startResize"
        >
          <div class="absolute inset-y-0 -left-1 -right-1 group-hover:theme-accent-soft"></div>
        </div>

        <!-- AI Assistant Panel (between code and output) -->
        <template v-if="showAIAssistant && databaseStore.assistantDock === 'code'">
          <div class="h-full overflow-hidden flex-shrink-0" :style="{ width: `${aiPanelWidth}%` }">
            <AssistantPanel :show="showAIAssistant" @close="showAIAssistant = false" />
          </div>

          <!-- Resize Handle (AI ↔ Output) -->
          <div
            class="w-1 theme-border-bg hover:theme-info-bg cursor-col-resize flex-shrink-0 transition-colors relative group"
            @mousedown="startResizeAI"
          >
            <div class="absolute inset-y-0 -left-1 -right-1 group-hover:theme-info-soft"></div>
          </div>
        </template>

        <!-- The mosaic: Output and the capture panels -->
        <div class="h-full overflow-hidden flex-1 min-w-0">
          <Mosaic
            ref="mosaicRef"
            :result="activeSession?.result ?? null"
            :is-executing="activeSession?.isExecuting ?? false"
            :started-at="activeSession?.startedAt ?? null"
            @cancel="handleCancel"
            @toggle-debugger="handleToggleDebugger"
            @toggle-pail="handleTogglePail"
          />
        </div>
      </div>

      <!-- Database Panel Resize Handle -->
      <div
        v-if="databaseStore.view === 'open'"
        class="h-1 theme-border-bg hover:theme-query-bg cursor-row-resize flex-shrink-0 transition-colors relative group"
        @mousedown="startResizeDatabase"
      >
        <div class="absolute inset-x-0 -top-1 -bottom-1 group-hover:theme-query-soft"></div>
      </div>

      <!-- Database Panel -->
      <Transition name="slide-up">
        <div
          v-if="databaseStore.isOpen"
          class="overflow-hidden flex-shrink-0"
          :style="{
            height: databaseStore.view === 'collapsed' ? 'var(--panel-header)' : `${drawerHeight}%`
          }"
        >
          <DatabasePanel ref="databasePanelRef" @close="databaseStore.closePanel()" />
        </div>
      </Transition>
    </div>

    <!-- Empty State -->
    <div v-else class="flex-1 flex items-center justify-center theme-text-muted">
      <p>Select a project to start coding</p>
    </div>

    <!-- History Modal -->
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
    <SaveSnippetPopover
      :open="snippetDraft !== null"
      :code="snippetDraft ?? ''"
      :anchor-el="saveSnippetButton"
      @close="snippetDraft = null"
    />
    <RunCodeModal
      v-if="aiStore.codeView"
      :code="aiStore.codeView.code"
      :model="aiStore.codeView.model"
      :line="aiStore.codeView.line"
      @close="aiStore.closeRunCode()"
      @insert="
        (code) => {
          insertAtCursor(code)
          aiStore.closeRunCode()
        }
      "
    />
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

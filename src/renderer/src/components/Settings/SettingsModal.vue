<script setup lang="ts">
import { ref, watch, onMounted, computed, type Component } from 'vue'
import {
  Bug,
  Code,
  Sparkles,
  RefreshCw,
  Eye,
  EyeOff,
  Check,
  X,
  Loader2,
  SlidersHorizontal,
  Laptop,
  Sailboat,
  Layers,
  Container,
  FileText,
  AlertCircle,
  ExternalLink,
  Download,
  RotateCcw,
  FolderOpen,
  Database
} from 'lucide-vue-next'
import type { UpdateStatus } from '../../../../preload/index'
import BaseModal from '../UI/BaseModal.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { modelAfterProviderSwitch } from '../../assistant/models'
import { useProjectStore } from '../../stores/projectStore'
import {
  AI_MODEL_OPTIONS,
  AI_PROVIDER_OPTIONS,
  AI_AUTOCOMPLETE_MODEL_DEFAULTS,
  EXTERNAL_EDITOR_OPTIONS,
  DEFAULT_VALUE_CAPTURE
} from '@shared/types'
import type {
  AISettings,
  AIAutocompleteSettings,
  AIModelInfo,
  AIProvider,
  DockerSettings,
  DockerDetectionResult,
  ExecutionMode,
  ExternalEditor,
  ResultMode
} from '@shared/types'

const settingsStore = useSettingsStore()
const projectStore = useProjectStore()

// Tab configuration
type TabId = 'debugger' | 'editor' | 'ai' | 'docker'
const activeTab = ref<TabId>('debugger')

const tabs = [
  { id: 'debugger' as TabId, label: 'Debugger', icon: Bug },
  { id: 'editor' as TabId, label: 'Editor', icon: Code },
  { id: 'ai' as TabId, label: 'AI', icon: Sparkles },
  { id: 'docker' as TabId, label: 'Environment', icon: SlidersHorizontal }
]

// Watch for initialTab from store to open on correct tab
watch(
  () => settingsStore.showModal,
  (isOpen) => {
    const legacy: Record<string, TabId> = { capture: 'debugger', assistant: 'ai', environment: 'docker', editor: 'editor' }
    if (isOpen && legacy[settingsStore.page]) {
      activeTab.value = legacy[settingsStore.page]
    }
  }
)

// Default autocomplete settings
const defaultAutocompleteSettings: AIAutocompleteSettings = {
  enabled: false,
  triggerDelay: 300,
  contextLines: 50,
  model: '',
  maxTokens: 128
}

// Default base prompt
const defaultBasePrompt = `## Environment
You are working in Laravel Tinker (artisan tinker), an interactive PHP REPL with full Laravel framework access.

## Rules
- Use Eloquent ORM for database operations (User::create(), Model::where(), etc.)
- Use Laravel facades (DB::, Cache::, Storage::, Http::, Log::, etc.)
- Use Laravel collections and helpers (collect(), Str::, Arr::, Carbon, etc.)
- NEVER use raw mysqli, PDO, or mysql_* functions
- NEVER use require/include for Laravel classes - they're autoloaded
- Follow Laravel conventions and PSR-12 coding standards

## Common Patterns
- Creating records: User::create(['name' => 'John', 'email' => 'john@example.com'])
- Querying: User::where('email', $email)->first()
- Updating: $user->update(['name' => 'Jane'])
- Deleting: $user->delete() or User::destroy($id)
- Relationships: $user->posts()->create([...])
- Raw queries: DB::select('SELECT * FROM users WHERE id = ?', [1])
- HTTP requests: Http::get('https://api.example.com/users')
- Caching: Cache::remember('key', 3600, fn() => User::all())
- Logging: Log::info('Message', ['context' => $data])`

// Default AI settings
const defaultAISettings: AISettings = {
  enabled: false,
  provider: 'openai',
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'gpt-4o',
  autocomplete: { ...defaultAutocompleteSettings },
  basePrompt: defaultBasePrompt,
  claudeCodePermissions: {
    modalShown: false,
    status: {
      documents: 'not_requested',
      downloads: 'not_requested',
      desktop: 'not_requested',
      pictures: 'not_requested'
    }
  }
}

// AI sub-tab configuration
type AISubTab = 'settings' | 'prompt'
const activeAISubTab = ref<AISubTab>('settings')

// Default form values
const defaultForm = {
  rayAutoStart: true,
  rayPort: 23517,
  debuggerGracePeriod: 5000,
  defaultTimeout: 30000,
  resultMode: 'auto' as ResultMode,
  valueCapture: { ...DEFAULT_VALUE_CAPTURE },
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'dark' as 'dark' | 'light',
  externalEditor: 'vscode' as ExternalEditor,
  externalEditorCustomCommand: '',
  ai: { ...defaultAISettings },
  featureFlags: {
    databaseConnectionSwitcher: false
  }
}

// Available font options
const fontOptions = ['Menlo', 'SF Mono', 'Monaco', 'Geist Mono', 'Fira Code', 'JetBrains Mono']

// Local form state (to allow editing without immediately saving)
const form = ref({ ...defaultForm })

// Guarded accessor so the toggle still renders if featureFlags is ever missing
// from the form (e.g. legacy settings.json predating this key).
const databaseSwitcherEnabled = computed({
  get: () => form.value.featureFlags?.databaseConnectionSwitcher ?? false,
  set: (val: boolean) => {
    if (!form.value.featureFlags) {
      form.value.featureFlags = { databaseConnectionSwitcher: val }
    } else {
      form.value.featureFlags.databaseConnectionSwitcher = val
    }
  }
})

// API key visibility toggles
const showOpenAIKey = ref(false)
const showAnthropicKey = ref(false)
const showGoogleKey = ref(false)

// Claude Code status
const claudeCodeStatus = ref<{ installed: boolean; authenticated: boolean } | null>(null)
const isCheckingClaudeCode = ref(false)

// Connection test state
const isTestingConnection = ref(false)
const connectionTestResult = ref<{ success: boolean; error?: string } | null>(null)

// Dynamic model list state (all providers)
const providerModels = ref<AIModelInfo[]>([])
const isLoadingModels = ref(false)
const modelFetchError = ref<string | null>(null)
const modelIsDeprecated = ref(false)
const modelsFetchedFromApi = ref(false)

const isSaving = ref(false)

// ============ Update State ============
const updateStatus = ref<UpdateStatus>({ state: 'idle' })
const appVersion = ref('')

// Check for updates
async function checkForUpdates() {
  updateStatus.value = { state: 'checking' }
  try {
    const status = await window.electronAPI.updateCheck()
    updateStatus.value = status
  } catch (error) {
    updateStatus.value = {
      state: 'error',
      error: error instanceof Error ? error.message : 'Failed to check for updates'
    }
  }
}

// Download update
async function downloadUpdate() {
  try {
    await window.electronAPI.updateDownload()
  } catch (error) {
    updateStatus.value = {
      state: 'error',
      error: error instanceof Error ? error.message : 'Failed to download update'
    }
  }
}

// Install update
function installUpdate() {
  window.electronAPI.updateInstall()
}

// ============ Docker Settings State ============
const dockerDetection = ref<DockerDetectionResult | null>(null)
const isDetectingDocker = ref(false)
const dockerExecutionMode = ref<ExecutionMode>('local')
const dockerComposePath = ref('')
const dockerComposeService = ref('')
const dockerContainerName = ref('')
const dockerPhpPath = ref('php')
const dockerWorkDir = ref('/var/www/html')
const dockerDbHost = ref('')
const dockerDbPort = ref<number | null>(null)
const isTestingDockerConnection = ref(false)
const dockerTestResult = ref<{
  success: boolean
  phpVersion?: string
  laravelVersion?: string
  error?: string
} | null>(null)
const isSavingDocker = ref(false)

// Available Docker services from detection
const availableDockerServices = computed(() => dockerDetection.value?.services || [])

// Docker brand icon (served from renderer/public)
const dockerIconPath = './icons/files/docker.svg'

// Execution modes for the segmented selector (Sail/Compose appear only when detected)
// `img` overrides `icon` when set (used for the Docker brand logo)
type DockerModeOption = {
  id: ExecutionMode
  label: string
  icon: Component
  img?: string
  hint: string
}

const dockerModes = computed<DockerModeOption[]>(() => {
  const modes: DockerModeOption[] = [
    { id: 'local', label: 'Local', icon: Laptop, hint: 'Runs on this machine using your local PHP' }
  ]
  if (dockerDetection.value?.hasSail) {
    modes.push({
      id: 'sail',
      label: 'Sail',
      icon: Sailboat,
      hint: 'Runs inside the Laravel Sail container'
    })
  }
  if (dockerDetection.value?.hasDockerCompose) {
    modes.push({
      id: 'docker-compose',
      label: 'Compose',
      icon: Layers,
      hint: 'Runs via docker compose exec'
    })
  }
  modes.push({
    id: 'docker',
    label: 'Docker',
    icon: Container,
    img: dockerIconPath,
    hint: 'Runs in a specific Docker container'
  })
  return modes
})

const activeDockerMode = computed(
  () => dockerModes.value.find((m) => m.id === dockerExecutionMode.value) ?? dockerModes.value[0]
)

// At 4 modes the labelled pills get cramped, so collapse to icon-only (label → tooltip)
const dockerModeIconOnly = computed(() => dockerModes.value.length >= 4)

// Current Docker settings as object
const currentDockerSettings = computed<DockerSettings | undefined>(() => {
  // Check if we have any non-default settings
  const hasDbOverrides = dockerDbHost.value || dockerDbPort.value
  const hasDockerSettings = dockerExecutionMode.value !== 'local'

  if (!hasDockerSettings && !hasDbOverrides) {
    return undefined
  }

  const settings: DockerSettings = {
    executionMode: dockerExecutionMode.value
  }

  if (dockerExecutionMode.value === 'sail') {
    if (dockerComposeService.value) {
      settings.composeService = dockerComposeService.value
    }
  } else if (dockerExecutionMode.value === 'docker-compose') {
    if (dockerComposePath.value) settings.composePath = dockerComposePath.value
    if (dockerComposeService.value) settings.composeService = dockerComposeService.value
    if (dockerPhpPath.value && dockerPhpPath.value !== 'php') settings.phpPath = dockerPhpPath.value
    if (dockerWorkDir.value && dockerWorkDir.value !== '/var/www/html')
      settings.workDir = dockerWorkDir.value
  } else if (dockerExecutionMode.value === 'docker') {
    if (dockerContainerName.value) settings.containerName = dockerContainerName.value
    if (dockerPhpPath.value && dockerPhpPath.value !== 'php') settings.phpPath = dockerPhpPath.value
    if (dockerWorkDir.value && dockerWorkDir.value !== '/var/www/html')
      settings.workDir = dockerWorkDir.value
  }

  // Database overrides apply to all execution modes
  if (dockerDbHost.value) settings.dbHost = dockerDbHost.value
  if (dockerDbPort.value) settings.dbPort = dockerDbPort.value

  return settings
})

// Load Docker settings when project tab is selected
async function loadDockerSettings() {
  if (!projectStore.activeProject) return

  isDetectingDocker.value = true
  dockerTestResult.value = null

  try {
    // Detect Docker configuration
    dockerDetection.value = await window.electronAPI.detectDocker(projectStore.activeProject.path)

    // Load existing project Docker settings
    const existingSettings = projectStore.activeProject.docker

    if (existingSettings) {
      dockerExecutionMode.value = existingSettings.executionMode
      dockerComposePath.value = existingSettings.composePath || ''
      dockerComposeService.value = existingSettings.composeService || ''
      dockerContainerName.value = existingSettings.containerName || ''
      dockerPhpPath.value = existingSettings.phpPath || 'php'
      dockerWorkDir.value = existingSettings.workDir || '/var/www/html'
      dockerDbHost.value = existingSettings.dbHost || ''
      dockerDbPort.value = existingSettings.dbPort || null
    } else {
      // Set defaults based on detection
      dockerExecutionMode.value = 'local'
      dockerComposePath.value = dockerDetection.value.dockerComposeFiles[0] || ''
      dockerComposeService.value = dockerDetection.value.defaultService || ''
      dockerContainerName.value = ''
      dockerPhpPath.value = 'php'
      dockerWorkDir.value = '/var/www/html'
      dockerDbHost.value = ''
      dockerDbPort.value = null

      // Auto-suggest Sail if detected
      if (dockerDetection.value.hasSail && dockerDetection.value.sailServiceName) {
        dockerExecutionMode.value = 'sail'
        dockerComposeService.value = dockerDetection.value.sailServiceName
      }
    }
  } catch (err) {
    console.error('Failed to detect Docker config:', err)
  } finally {
    isDetectingDocker.value = false
  }
}

// Test Docker connection
async function testDockerConnection() {
  if (!projectStore.activeProject) return

  isTestingDockerConnection.value = true
  dockerTestResult.value = null

  try {
    dockerTestResult.value = await window.electronAPI.testDockerConnection(
      projectStore.activeProject.path,
      currentDockerSettings.value
    )
  } catch (err) {
    dockerTestResult.value = {
      success: false,
      error: err instanceof Error ? err.message : 'Unknown error'
    }
  } finally {
    isTestingDockerConnection.value = false
  }
}

// Save Docker settings
async function saveDockerSettings() {
  if (!projectStore.activeProject) return

  isSavingDocker.value = true

  try {
    await window.electronAPI.updateProjectDocker(
      projectStore.activeProject.id,
      currentDockerSettings.value
    )
    // Refresh project data
    await projectStore.loadProjects()
  } catch (err) {
    console.error('Failed to save Docker settings:', err)
  } finally {
    isSavingDocker.value = false
  }
}

// Watch for tab changes to load Docker settings
watch(activeTab, (newTab) => {
  if (newTab === 'docker' && projectStore.activeProject) {
    loadDockerSettings()
  }
  if (newTab === 'ai' && providerModels.value.length === 0) {
    fetchModels()
  }
})

// Reset Docker test result when mode changes
watch(dockerExecutionMode, () => {
  dockerTestResult.value = null
})

// Timeout slider configuration
const timeoutConfig = {
  min: 5000,
  max: 120000,
  step: 5000,
  ticks: [5000, 120000] // Values to show as labels (min and max only)
}

// Calculate tick positions as percentages
const timeoutTicks = computed(() => {
  const { min, max, ticks } = timeoutConfig
  const range = max - min
  return ticks.map((value) => ({
    value,
    label: `${value / 1000}s`,
    position: ((value - min) / range) * 100
  }))
})

// Merge settings with defaults to handle missing properties
function syncFormWithSettings() {
  const settings = settingsStore.settings
  form.value = {
    ...defaultForm,
    ...settings,
    ai: {
      ...defaultAISettings,
      ...settings.ai,
      autocomplete: {
        ...defaultAutocompleteSettings,
        ...(settings.ai?.autocomplete || {})
      },
      basePrompt: settings.ai?.basePrompt ?? defaultBasePrompt
    },
    featureFlags: {
      ...defaultForm.featureFlags,
      ...settings.featureFlags
    },
    valueCapture: { ...DEFAULT_VALUE_CAPTURE, ...(settings.valueCapture || {}) }
  }
  // Reset connection test when syncing
  connectionTestResult.value = null
}

// Reset base prompt to default
function resetBasePrompt() {
  form.value.ai.basePrompt = defaultBasePrompt
}

// Fetch models dynamically from the current provider
// Set by the provider watch; the next Claude Code fetch replaces a model the new provider does not list
let providerSwitched = false

async function fetchModels(provider?: AIProvider, forceRefresh = false) {
  const p = provider || form.value.ai.provider
  isLoadingModels.value = true
  modelFetchError.value = null
  modelIsDeprecated.value = false
  modelsFetchedFromApi.value = false

  // Claude Code uses CLI auth: check status, then list its models live from the CLI
  if (p === 'claude-code') {
    isCheckingClaudeCode.value = true
    try {
      claudeCodeStatus.value = await window.electronAPI.aiCheckClaudeCodeStatus()
    } catch {
      claudeCodeStatus.value = { installed: false, authenticated: false }
    }
    isCheckingClaudeCode.value = false
    if (!claudeCodeStatus.value.installed) {
      modelFetchError.value = 'Claude Code CLI is not installed'
    } else if (!claudeCodeStatus.value.authenticated) {
      modelFetchError.value = 'Claude Code CLI is not authenticated'
    } else {
      try {
        const result = await window.electronAPI.aiGetModels('claude-code', forceRefresh)
        providerModels.value = result.models
        modelsFetchedFromApi.value = result.available
        if (result.error) modelFetchError.value = result.error
        // A model carried over from another provider is replaced by the first listed one;
        // a model the list no longer has (but was not just switched to) is flagged, not replaced
        if (result.models.length > 0 && !result.models.some((m) => m.id === form.value.ai.model)) {
          if (providerSwitched) {
            form.value.ai.model = modelAfterProviderSwitch(result.models, form.value.ai.model)
          } else {
            modelIsDeprecated.value = true
          }
        }
      } catch (error) {
        modelFetchError.value = error instanceof Error ? error.message : 'Could not list models'
      }
      providerSwitched = false
    }
    isLoadingModels.value = false
    return
  }

  // For non-Ollama providers, check if API key exists
  if (p !== 'ollama') {
    const keyMap: Record<string, string | undefined> = {
      openai: form.value.ai.openaiApiKey,
      anthropic: form.value.ai.anthropicApiKey,
      google: form.value.ai.googleApiKey
    }
    if (!keyMap[p]) {
      // No API key — use hardcoded defaults
      providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
      isLoadingModels.value = false
      return
    }
  }

  try {
    // Save settings first so main process has the current API key
    await settingsStore.updateSettings(form.value)
    const result = await window.electronAPI.aiGetModels(p, forceRefresh)
    if (result.available && result.models.length > 0) {
      providerModels.value = result.models
      modelsFetchedFromApi.value = true
      // Check if current model is still available
      if (!result.models.some((m) => m.id === form.value.ai.model)) {
        modelIsDeprecated.value = true
      }
      if (result.error) {
        modelFetchError.value = result.error
      }
    } else {
      // Fall back to hardcoded defaults
      providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
      modelFetchError.value = result.error ?? null
    }
  } catch (error) {
    providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
    modelFetchError.value = error instanceof Error ? error.message : 'Failed to fetch models'
  } finally {
    isLoadingModels.value = false
  }
}

// Available models for current provider
const availableModels = computed<AIModelInfo[]>(() => {
  return providerModels.value.length > 0
    ? providerModels.value
    : AI_MODEL_OPTIONS[form.value.ai.provider].map((id) => ({ id }))
})

// Available autocomplete models (all models from current provider)
const availableAutocompleteModels = computed<AIModelInfo[]>(() => {
  return providerModels.value.length > 0
    ? providerModels.value
    : AI_MODEL_OPTIONS[form.value.ai.provider].map((id) => ({ id }))
})

// Default fast model for autocomplete (varies by provider)
const defaultFastModel = computed(() => {
  if (form.value.ai.provider === 'ollama') {
    // For Ollama, use the first available model or indicate none available
    return providerModels.value.length > 0 ? providerModels.value[0].id : 'none'
  }
  return AI_AUTOCOMPLETE_MODEL_DEFAULTS[form.value.ai.provider] || ''
})

// Whether the current provider has an API key configured
const hasApiKey = computed(() => {
  const p = form.value.ai.provider
  if (p === 'ollama') return true
  const keyMap: Record<string, string | undefined> = {
    openai: form.value.ai.openaiApiKey,
    anthropic: form.value.ai.anthropicApiKey,
    google: form.value.ai.googleApiKey
  }
  return !!keyMap[p]
})

// Reset model when provider changes
watch(
  () => form.value.ai.provider,
  (newProvider, oldProvider) => {
    // Reset connection test result when provider changes
    connectionTestResult.value = null
    // A model the picker chose must survive a visit here; a model carried over from another
    // provider is replaced once the new provider's list is in (see fetchModels)
    providerSwitched = oldProvider !== undefined && oldProvider !== newProvider
    if (newProvider === 'claude-code' && !form.value.ai.model) {
      form.value.ai.model = 'sonnet'
    }
    // Fetch models for the new provider
    fetchModels(newProvider)
  }
)

// Auto-fetch models when API key changes (debounced)
let apiKeyFetchTimeout: ReturnType<typeof setTimeout> | null = null
watch(
  () => [form.value.ai.openaiApiKey, form.value.ai.anthropicApiKey, form.value.ai.googleApiKey],
  () => {
    if (apiKeyFetchTimeout) clearTimeout(apiKeyFetchTimeout)
    // Only fetch if the current provider now has a key and we haven't fetched yet
    if (hasApiKey.value && !modelsFetchedFromApi.value) {
      apiKeyFetchTimeout = setTimeout(() => {
        fetchModels()
      }, 800)
    }
  }
)

// Test AI connection
async function testConnection() {
  isTestingConnection.value = true
  connectionTestResult.value = null

  try {
    // Save current settings first so the test uses them
    await settingsStore.updateSettings(form.value)
    // main words the error the same way the chat's error card does
    connectionTestResult.value = await window.electronAPI.aiTestConnection()
  } catch (error) {
    connectionTestResult.value = {
      success: false,
      error: error instanceof Error ? error.message : 'Connection failed'
    }
  } finally {
    isTestingConnection.value = false
  }
}

// Sync form with store when modal opens
watch(
  () => settingsStore.showModal,
  (isOpen) => {
    if (isOpen) {
      syncFormWithSettings()
      // Fetch models only if opening directly on the AI tab
      if (activeTab.value === 'ai') {
        fetchModels()
      }
    }
  }
)

onMounted(async () => {
  await settingsStore.loadSettings()
  syncFormWithSettings()

  // Get app version
  const info = await window.electronAPI.getAppInfo()
  appVersion.value = info.version

  // Get current update status
  const status = await window.electronAPI.updateGetStatus()
  updateStatus.value = status

  // Listen for update status changes
  window.electronAPI.onUpdateStatus((status) => {
    updateStatus.value = status
  })
})

async function handleSave() {
  isSaving.value = true
  try {
    await settingsStore.updateSettings(form.value)
    settingsStore.closeModal()
  } catch (error) {
    console.error('Failed to save settings:', error)
  } finally {
    isSaving.value = false
  }
}

async function handleReset() {
  await settingsStore.resetSettings()
  syncFormWithSettings()
}

function handleClose() {
  settingsStore.closeModal()
}

// Format timeout for display
function formatTimeout(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  return `${ms / 1000}s`
}
</script>

<template>
  <BaseModal title="Preferences" :open="settingsStore.showModal" size="md" @close="handleClose">
    <!-- Tabs -->
    <template #header>
      <div class="flex gap-1">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="flex items-center gap-1.5 px-2 py-0.5 text-xs rounded transition-colors"
          :class="
            activeTab === tab.id
              ? 'theme-accent-bg'
              : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
          "
          :style="activeTab === tab.id ? { color: 'var(--accent-text)' } : {}"
        >
          <component :is="tab.icon" class="w-3.5 h-3.5" />
          {{ tab.label }}
        </button>
      </div>
    </template>

    <div class="p-4 space-y-4">
      <!-- Debugger Tab -->
      <div v-if="activeTab === 'debugger'" class="space-y-4">
        <!-- Auto-start toggle -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Auto-start server</label>
            <p class="text-xs theme-text-muted mt-0.5">
              Start Debugger server automatically when the app launches
            </p>
          </div>
          <button
            @click="form.rayAutoStart = !form.rayAutoStart"
            :class="[
              'relative w-11 h-6 rounded-full transition-colors',
              form.rayAutoStart ? 'theme-accent-bg' : 'theme-bg-tertiary'
            ]"
          >
            <span
              :class="[
                'absolute top-1 w-4 h-4 rounded-full bg-white transition-all',
                form.rayAutoStart ? 'left-6' : 'left-1'
              ]"
            />
          </button>
        </div>

        <!-- Port input -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Server port</label>
            <p class="text-xs theme-text-muted mt-0.5">Port for Debugger server to listen on</p>
          </div>
          <input
            v-model.number="form.rayPort"
            type="number"
            min="1024"
            max="65535"
            class="w-24 px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none"
          />
        </div>

        <!-- Default timeout -->
        <div class="py-2">
          <div class="flex items-center justify-between mb-2">
            <div>
              <label class="text-sm theme-text-primary">Execution timeout</label>
              <p class="text-xs theme-text-muted mt-0.5">
                Maximum execution time for Tinker commands
              </p>
            </div>
            <span class="text-sm theme-text-secondary font-mono">{{
              formatTimeout(form.defaultTimeout)
            }}</span>
          </div>
          <input
            v-model.number="form.defaultTimeout"
            type="range"
            :min="timeoutConfig.min"
            :max="timeoutConfig.max"
            :step="timeoutConfig.step"
            class="w-full h-2 theme-bg-tertiary rounded-lg appearance-none cursor-pointer accent-[var(--accent-color)] focus:outline-none focus:ring-0 border-0 focus:border-0"
            style="-webkit-appearance: none; outline: none"
          />
          <div class="relative h-4 text-[10px] theme-text-muted mt-1 px-[6px]">
            <span
              v-for="tick in timeoutTicks"
              :key="tick.value"
              class="absolute -translate-x-1/2"
              :style="{ left: `${tick.position}%` }"
              >{{ tick.label }}</span
            >
          </div>
        </div>

        <!-- Debugger grace period -->
        <div class="py-2">
          <div class="flex items-center justify-between mb-2">
            <div>
              <label class="text-sm theme-text-primary">Event grace period</label>
              <p class="text-xs theme-text-muted mt-0.5">
                Time window after execution to capture delayed debugger events
              </p>
            </div>
            <span class="text-sm theme-text-secondary font-mono">{{
              formatTimeout(form.debuggerGracePeriod)
            }}</span>
          </div>
          <input
            v-model.number="form.debuggerGracePeriod"
            type="range"
            min="0"
            max="30000"
            step="1000"
            class="w-full h-2 theme-bg-tertiary rounded-lg appearance-none cursor-pointer accent-[var(--accent-color)] focus:outline-none focus:ring-0 border-0 focus:border-0"
            style="-webkit-appearance: none; outline: none"
          />
          <div class="flex justify-between text-[10px] theme-text-muted mt-1 px-[2px]">
            <span>0s</span>
            <span>30s</span>
          </div>
        </div>

        <!-- Captured values -->
        <div class="border-t theme-border pt-4 mt-4">
          <h3 class="text-sm font-medium theme-text-primary">Captured values</h3>
          <p class="text-xs theme-text-muted mt-0.5">
            How much of each result the runner keeps for the output and detail views. Anything beyond is cut and the detail says so.
          </p>
        </div>
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Items per level</label>
            <p class="text-xs theme-text-muted mt-0.5">Array entries, collection items and object properties (10–5000)</p>
          </div>
          <input
            v-model.number="form.valueCapture.maxItems"
            type="number"
            min="10"
            max="5000"
            step="10"
            class="w-24 px-2 py-1 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary text-right focus:border-[var(--accent-color)] focus:outline-none"
          />
        </div>
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">String length</label>
            <p class="text-xs theme-text-muted mt-0.5">Kilobytes kept per string (1–1000)</p>
          </div>
          <input
            :value="Math.round(form.valueCapture.maxString / 1000)"
            type="number"
            min="1"
            max="1000"
            class="w-24 px-2 py-1 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary text-right focus:border-[var(--accent-color)] focus:outline-none"
            @input="form.valueCapture.maxString = Number(($event.target as HTMLInputElement).value) * 1000"
          />
        </div>
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Depth</label>
            <p class="text-xs theme-text-muted mt-0.5">Nesting kept before a value is folded (2–20)</p>
          </div>
          <input
            v-model.number="form.valueCapture.maxDepth"
            type="number"
            min="2"
            max="20"
            class="w-24 px-2 py-1 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary text-right focus:border-[var(--accent-color)] focus:outline-none"
          />
        </div>

        <!-- Experimental Features -->
        <div class="border-t theme-border pt-4 mt-4">
          <div class="flex items-center gap-2 mb-3">
            <Database class="w-4 h-4 theme-text-secondary" />
            <h3 class="text-sm font-medium theme-text-primary">Experimental Features</h3>
          </div>

          <div class="flex items-center justify-between py-2">
            <div>
              <label class="text-sm theme-text-primary">Database connection switcher</label>
              <p class="text-xs theme-text-muted mt-0.5">
                Show a dropdown to switch between available database connections
              </p>
            </div>
            <button
              @click="databaseSwitcherEnabled = !databaseSwitcherEnabled"
              :class="[
                'relative w-11 h-6 rounded-full transition-colors',
                databaseSwitcherEnabled ? 'theme-accent-bg' : 'theme-bg-tertiary'
              ]"
            >
              <span
                :class="[
                  'absolute top-1 w-4 h-4 rounded-full bg-white transition-all',
                  databaseSwitcherEnabled ? 'left-6' : 'left-1'
                ]"
              />
            </button>
          </div>
        </div>
      </div>

      <!-- Editor Tab -->
      <div v-if="activeTab === 'editor'" class="space-y-4">
        <!-- Theme -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Theme</label>
            <p class="text-xs theme-text-muted mt-0.5">App color theme</p>
          </div>
          <select
            v-model="form.theme"
            class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
          >
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </div>

        <!-- Font family -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Font family</label>
            <p class="text-xs theme-text-muted mt-0.5">
              Editor font (system fonts + popular dev fonts)
            </p>
          </div>
          <select
            v-model="form.editorFontFamily"
            class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
            :style="{ fontFamily: form.editorFontFamily }"
          >
            <option
              v-for="font in fontOptions"
              :key="font"
              :value="font"
              :style="{ fontFamily: font }"
            >
              {{ font }}
            </option>
          </select>
        </div>

        <!-- Font size -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Font size</label>
            <p class="text-xs theme-text-muted mt-0.5">Editor font size in pixels</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              @click="form.editorFontSize = Math.max(10, form.editorFontSize - 1)"
              class="w-7 h-7 flex items-center justify-center rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            >
              -
            </button>
            <span class="w-8 text-center text-sm theme-text-primary font-mono">{{
              form.editorFontSize
            }}</span>
            <button
              @click="form.editorFontSize = Math.min(24, form.editorFontSize + 1)"
              class="w-7 h-7 flex items-center justify-center rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            >
              +
            </button>
          </div>
        </div>

        <!-- Line height -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Line height</label>
            <p class="text-xs theme-text-muted mt-0.5">Editor line height in pixels</p>
          </div>
          <div class="flex items-center gap-2">
            <button
              @click="form.editorLineHeight = Math.max(16, form.editorLineHeight - 2)"
              class="w-7 h-7 flex items-center justify-center rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            >
              -
            </button>
            <span class="w-8 text-center text-sm theme-text-primary font-mono">{{
              form.editorLineHeight
            }}</span>
            <button
              @click="form.editorLineHeight = Math.min(40, form.editorLineHeight + 2)"
              class="w-7 h-7 flex items-center justify-center rounded theme-bg-tertiary theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            >
              +
            </button>
          </div>
        </div>

        <!-- External Editor Section -->
        <div class="border-t theme-border pt-4 mt-4">
          <div class="flex items-center gap-2 mb-3">
            <ExternalLink class="w-4 h-4 theme-text-secondary" />
            <h3 class="text-sm font-medium theme-text-primary">External Editor</h3>
          </div>

          <!-- Editor selection -->
          <div class="flex items-center justify-between py-2">
            <div>
              <label class="text-sm theme-text-primary">Preferred editor</label>
              <p class="text-xs theme-text-muted mt-0.5">
                Used when opening files externally from the file browser
              </p>
            </div>
            <select
              v-model="form.externalEditor"
              class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
            >
              <option
                v-for="editor in EXTERNAL_EDITOR_OPTIONS"
                :key="editor.value"
                :value="editor.value"
              >
                {{ editor.label }}
              </option>
            </select>
          </div>

          <!-- Custom command input -->
          <div v-if="form.externalEditor === 'custom'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Custom command</label>
                <p class="text-xs theme-text-muted mt-0.5">CLI command for your editor</p>
              </div>
            </div>
            <input
              v-model="form.externalEditorCustomCommand"
              type="text"
              placeholder="e.g., nvim, vim, emacs"
              class="w-full px-3 py-2 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
            />
            <p class="text-xs theme-text-muted mt-1.5">
              The command must be available in your PATH
            </p>
          </div>
        </div>

        <!-- Updates Section -->
        <div class="border-t theme-border pt-4 mt-4">
          <div class="flex items-center gap-2 mb-3">
            <Download class="w-4 h-4 theme-text-secondary" />
            <h3 class="text-sm font-medium theme-text-primary">Updates</h3>
          </div>

          <div class="flex items-center justify-between py-2">
            <div>
              <label class="text-sm theme-text-primary">Current version</label>
              <p class="text-xs theme-text-muted mt-0.5">Laradebug v{{ appVersion }}</p>
            </div>
            <div class="flex items-center gap-2">
              <!-- Check for updates button -->
              <button
                v-if="updateStatus.state === 'idle' || updateStatus.state === 'checking' || updateStatus.state === 'not-available' || updateStatus.state === 'error'"
                @click="checkForUpdates"
                :disabled="updateStatus.state === 'checking'"
                class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50"
              >
                <Loader2 v-if="updateStatus.state === 'checking'" class="w-4 h-4 animate-spin" />
                <RefreshCw v-else class="w-4 h-4" />
                {{ updateStatus.state === 'checking' ? 'Checking...' : 'Check for Updates' }}
              </button>

              <!-- Download button -->
              <button
                v-if="updateStatus.state === 'available'"
                @click="downloadUpdate"
                class="flex items-center gap-2 px-3 py-1.5 text-sm theme-accent-bg rounded transition-colors"
                style="color: var(--accent-text)"
              >
                <Download class="w-4 h-4" />
                Download v{{ updateStatus.info?.version }}
              </button>

              <!-- Install button -->
              <button
                v-if="updateStatus.state === 'downloaded'"
                @click="installUpdate"
                class="flex items-center gap-2 px-3 py-1.5 text-sm bg-green-500 text-white rounded hover:bg-green-600 transition-colors"
              >
                <RotateCcw class="w-4 h-4" />
                Restart to Update
              </button>
            </div>
          </div>

          <!-- Update status messages -->
          <div v-if="updateStatus.state === 'downloading'" class="py-2">
            <div class="flex items-center justify-between text-xs theme-text-muted mb-1">
              <span>Downloading update...</span>
              <span v-if="updateStatus.progress">{{ Math.round(updateStatus.progress.percent) }}%</span>
            </div>
            <div class="w-full h-1.5 theme-bg-tertiary rounded-full overflow-hidden">
              <div
                class="h-full theme-accent-bg transition-all duration-300"
                :style="{ width: `${updateStatus.progress?.percent || 0}%` }"
              ></div>
            </div>
          </div>

          <div v-if="updateStatus.state === 'not-available'" class="flex items-center gap-2 text-xs text-green-500 py-2">
            <Check class="w-3 h-3" />
            You're on the latest version
          </div>

          <div v-if="updateStatus.state === 'downloaded'" class="flex items-center gap-2 text-xs text-green-500 py-2">
            <Check class="w-3 h-3" />
            Update downloaded! Restart the app to install.
          </div>

          <div v-if="updateStatus.state === 'error'" class="flex items-center gap-2 text-xs text-red-500 py-2">
            <X class="w-3 h-3" />
            {{ updateStatus.error || 'Failed to check for updates' }}
          </div>
        </div>
      </div>

      <!-- AI Tab -->
      <div v-if="activeTab === 'ai'" class="space-y-4">
        <!-- AI Sub-tabs -->
        <div class="flex gap-1 border-b theme-border pb-2 mb-4">
          <button
            @click="activeAISubTab = 'settings'"
            class="flex items-center gap-1.5 px-3 py-1 text-sm rounded transition-colors"
            :class="
              activeAISubTab === 'settings'
                ? 'theme-accent-bg'
                : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
            "
            :style="activeAISubTab === 'settings' ? { color: 'var(--accent-text)' } : {}"
          >
            <SlidersHorizontal class="w-3.5 h-3.5" />
            Settings
          </button>
          <button
            @click="activeAISubTab = 'prompt'"
            class="flex items-center gap-1.5 px-3 py-1 text-sm rounded transition-colors"
            :class="
              activeAISubTab === 'prompt'
                ? 'theme-accent-bg'
                : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
            "
            :style="activeAISubTab === 'prompt' ? { color: 'var(--accent-text)' } : {}"
          >
            <FileText class="w-3.5 h-3.5" />
            Base Prompt
          </button>
        </div>

        <!-- Settings Sub-tab -->
        <div v-if="activeAISubTab === 'settings'" class="space-y-4">
          <!-- Enable AI toggle -->
          <div class="flex items-center justify-between py-2">
            <div>
              <label class="text-sm theme-text-primary">Enable AI Assistant</label>
              <p class="text-xs theme-text-muted mt-0.5">
                Use AI to help with code suggestions and debugging
              </p>
            </div>
            <button
              @click="form.ai.enabled = !form.ai.enabled"
              :class="[
                'relative w-11 h-6 rounded-full transition-colors',
                form.ai.enabled ? 'theme-accent-bg' : 'theme-bg-tertiary'
              ]"
            >
              <span
                :class="[
                  'absolute top-1 w-4 h-4 rounded-full bg-white transition-all',
                  form.ai.enabled ? 'left-6' : 'left-1'
                ]"
              />
            </button>
          </div>

          <!-- Provider selection -->
          <div class="flex items-center justify-between py-2">
            <div>
              <label class="text-sm theme-text-primary">Provider</label>
              <p class="text-xs theme-text-muted mt-0.5">AI service provider</p>
            </div>
            <select
              v-model="form.ai.provider"
              class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
            >
              <option v-for="opt in AI_PROVIDER_OPTIONS" :key="opt.value" :value="opt.value">
                {{ opt.label }}
              </option>
            </select>
          </div>

          <!-- OpenAI API Key -->
          <div v-if="form.ai.provider === 'openai'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">OpenAI API Key</label>
                <p class="text-xs theme-text-muted mt-0.5">Your OpenAI API key</p>
              </div>
            </div>
            <div class="relative">
              <input
                v-model="form.ai.openaiApiKey"
                :type="showOpenAIKey ? 'text' : 'password'"
                placeholder="sk-..."
                class="w-full px-3 py-2 pr-10 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
              />
              <button
                type="button"
                @click="showOpenAIKey = !showOpenAIKey"
                class="absolute right-2 top-1/2 -translate-y-1/2 theme-text-muted hover:theme-text-primary"
              >
                <Eye v-if="!showOpenAIKey" class="w-4 h-4" />
                <EyeOff v-else class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Anthropic API Key -->
          <div v-if="form.ai.provider === 'anthropic'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Anthropic API Key</label>
                <p class="text-xs theme-text-muted mt-0.5">Your Anthropic API key</p>
              </div>
            </div>
            <div class="relative">
              <input
                v-model="form.ai.anthropicApiKey"
                :type="showAnthropicKey ? 'text' : 'password'"
                placeholder="sk-ant-..."
                class="w-full px-3 py-2 pr-10 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
              />
              <button
                type="button"
                @click="showAnthropicKey = !showAnthropicKey"
                class="absolute right-2 top-1/2 -translate-y-1/2 theme-text-muted hover:theme-text-primary"
              >
                <Eye v-if="!showAnthropicKey" class="w-4 h-4" />
                <EyeOff v-else class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Google API Key -->
          <div v-if="form.ai.provider === 'google'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Google API Key</label>
                <p class="text-xs theme-text-muted mt-0.5">Your Google AI API key</p>
              </div>
            </div>
            <div class="relative">
              <input
                v-model="form.ai.googleApiKey"
                :type="showGoogleKey ? 'text' : 'password'"
                placeholder="AIza..."
                class="w-full px-3 py-2 pr-10 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
              />
              <button
                type="button"
                @click="showGoogleKey = !showGoogleKey"
                class="absolute right-2 top-1/2 -translate-y-1/2 theme-text-muted hover:theme-text-primary"
              >
                <Eye v-if="!showGoogleKey" class="w-4 h-4" />
                <EyeOff v-else class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Ollama Base URL -->
          <div v-if="form.ai.provider === 'ollama'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Ollama URL</label>
                <p class="text-xs theme-text-muted mt-0.5">URL of your Ollama server</p>
              </div>
            </div>
            <div class="flex gap-2">
              <input
                v-model="form.ai.ollamaBaseUrl"
                type="text"
                placeholder="http://localhost:11434"
                class="flex-1 px-3 py-2 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
              />
              <button
                @click="fetchModels(undefined, true)"
                :disabled="isLoadingModels"
                class="px-3 py-2 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50"
                title="Refresh models"
              >
                <RefreshCw v-if="!isLoadingModels" class="w-4 h-4" />
                <Loader2 v-else class="w-4 h-4 animate-spin" />
              </button>
            </div>
            <!-- Ollama tool calling info -->
            <div
              class="mt-3 flex items-start gap-2 p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30"
            >
              <AlertCircle class="w-4 h-4 text-blue-500 flex-shrink-0 mt-0.5" />
              <div class="text-xs text-blue-600 dark:text-blue-400">
                <span class="font-medium">Tool calling:</span> Currently disabled for Ollama. Models
                like <span class="font-mono">llama3.1</span>,
                <span class="font-mono">qwen2.5</span>, and
                <span class="font-mono">mistral</span> support it.
                <a
                  href="https://ollama.com/search?c=tools"
                  target="_blank"
                  class="underline hover:no-underline ml-1"
                  >See compatible models</a
                >
              </div>
            </div>
          </div>

          <!-- Claude Code Status -->
          <div v-if="form.ai.provider === 'claude-code'" class="py-2">
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Claude Code CLI</label>
                <p class="text-xs theme-text-muted mt-0.5">
                  Uses your Claude Pro/Max subscription. No API key needed.
                </p>
              </div>
            </div>
            <div class="flex items-center gap-2 mb-3">
              <div
                v-if="isCheckingClaudeCode"
                class="flex items-center gap-2 text-sm theme-text-muted"
              >
                <Loader2 class="w-4 h-4 animate-spin" />
                Checking Claude Code status...
              </div>
              <div
                v-else-if="claudeCodeStatus?.installed && claudeCodeStatus?.authenticated"
                class="flex items-center gap-2 text-sm text-green-500"
              >
                <Check class="w-4 h-4" />
                Connected
              </div>
              <div
                v-else-if="claudeCodeStatus?.installed && !claudeCodeStatus?.authenticated"
                class="flex items-center gap-2 text-sm text-amber-500"
              >
                <AlertCircle class="w-4 h-4" />
                Not authenticated
              </div>
              <div v-else-if="claudeCodeStatus" class="flex items-center gap-2 text-sm text-red-500">
                <X class="w-4 h-4" />
                Not installed
              </div>
              <button
                @click="fetchModels('claude-code', true)"
                :disabled="isCheckingClaudeCode"
                class="ml-auto px-3 py-1.5 text-xs theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50"
              >
                <RefreshCw v-if="!isCheckingClaudeCode" class="w-3 h-3" />
                <Loader2 v-else class="w-3 h-3 animate-spin" />
              </button>
            </div>
            <div
              class="flex items-start gap-2 p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30"
            >
              <AlertCircle class="w-4 h-4 text-blue-500 flex-shrink-0 mt-0.5" />
              <div class="text-xs text-blue-600 dark:text-blue-400">
                <span class="font-medium">Requirements:</span> Install Claude Code CLI and
                authenticate by running
                <span class="font-mono">claude</span> in your terminal. Autocomplete is not
                available with this provider.
              </div>
            </div>
          </div>

          <!-- Model selection -->
          <div class="py-2">
            <div class="flex items-center justify-between">
              <div>
                <label class="text-sm theme-text-primary">Model</label>
                <p class="text-xs theme-text-muted mt-0.5">AI model to use</p>
              </div>
              <div class="flex items-center gap-2">
                <Loader2
                  v-if="isLoadingModels"
                  class="w-4 h-4 animate-spin theme-text-muted"
                />
                <select
                  v-model="form.ai.model"
                  :disabled="isLoadingModels || availableModels.length === 0"
                  class="px-3 py-1.5 text-sm theme-bg-tertiary border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer disabled:opacity-50"
                  :class="modelIsDeprecated ? 'border-amber-500' : 'theme-border'"
                >
                  <option
                    v-if="availableModels.length === 0"
                    value=""
                    disabled
                  >
                    {{ isLoadingModels ? 'Loading...' : 'No models found' }}
                  </option>
                  <option v-for="model in availableModels" :key="model.id" :value="model.id">
                    {{ model.displayName || model.id }}
                  </option>
                </select>
                <button
                  @click="fetchModels(undefined, true)"
                  :disabled="isLoadingModels || !hasApiKey"
                  class="p-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50"
                  :title="hasApiKey ? 'Refresh models' : 'Add an API key to fetch models'"
                >
                  <RefreshCw class="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <!-- Model fetch status -->
            <div v-if="modelFetchError" class="mt-2 flex items-center gap-1.5 text-xs text-red-500">
              <X class="w-3 h-3" />
              {{ modelFetchError }}
            </div>
            <div
              v-else-if="!isLoadingModels && modelsFetchedFromApi && providerModels.length > 0"
              class="mt-2 flex items-center gap-1.5 text-xs text-green-500"
            >
              <Check class="w-3 h-3" />
              {{ providerModels.length }} model{{ providerModels.length === 1 ? '' : 's' }}
              available
            </div>
            <div
              v-else-if="!isLoadingModels && !hasApiKey && form.ai.provider !== 'ollama'"
              class="mt-2 flex items-center gap-1.5 text-xs theme-text-muted"
            >
              <AlertCircle class="w-3 h-3" />
              Add your API key above to fetch the latest available models
            </div>
            <div
              v-if="modelIsDeprecated"
              class="mt-2 flex items-center gap-1.5 text-xs text-amber-500"
            >
              <AlertCircle class="w-3 h-3" />
              Selected model not found — it may have been deprecated. Please select a new model.
            </div>
          </div>

          <!-- Test connection -->
          <div class="py-2">
            <div class="flex items-center gap-3">
              <button
                @click="testConnection"
                :disabled="isTestingConnection || !form.ai.enabled"
                class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Loader2 v-if="isTestingConnection" class="w-4 h-4 animate-spin" />
                <Sparkles v-else class="w-4 h-4" />
                {{ isTestingConnection ? 'Testing...' : 'Test Connection' }}
              </button>
              <div v-if="connectionTestResult" class="flex items-center gap-1.5 text-sm">
                <Check v-if="connectionTestResult.success" class="w-4 h-4 text-green-500" />
                <X v-else class="w-4 h-4 text-red-500" />
                <span :class="connectionTestResult.success ? 'text-green-500' : 'text-red-500'">
                  {{ connectionTestResult.success ? 'Connected' : connectionTestResult.error }}
                </span>
              </div>
            </div>
          </div>

          <!-- Code Autocomplete Section -->
          <div
            class="border-t theme-border pt-4 mt-4"
            :class="{ 'opacity-50 pointer-events-none': form.ai.provider === 'claude-code' }"
          >
            <h3 class="text-sm font-medium theme-text-primary mb-3">
              Code Autocomplete
              <span
                v-if="form.ai.provider === 'claude-code'"
                class="text-xs font-normal theme-text-muted ml-2"
                >(not available with Claude Code)</span
              >
            </h3>

            <!-- Enable toggle -->
            <div class="flex items-center justify-between py-2">
              <div>
                <label class="text-sm theme-text-primary">Enable AI Autocomplete</label>
                <p class="text-xs theme-text-muted mt-0.5">
                  Get inline ghost text suggestions as you type
                </p>
              </div>
              <button
                @click="form.ai.autocomplete.enabled = !form.ai.autocomplete.enabled"
                :disabled="!form.ai.enabled"
                :class="[
                  'relative w-11 h-6 rounded-full transition-colors',
                  form.ai.autocomplete.enabled && form.ai.enabled
                    ? 'theme-accent-bg'
                    : 'theme-bg-tertiary',
                  !form.ai.enabled ? 'opacity-50 cursor-not-allowed' : ''
                ]"
              >
                <span
                  :class="[
                    'absolute top-1 w-4 h-4 rounded-full bg-white transition-all',
                    form.ai.autocomplete.enabled && form.ai.enabled ? 'left-6' : 'left-1'
                  ]"
                />
              </button>
            </div>

            <!-- Trigger delay slider -->
            <div class="py-2">
              <div class="flex items-center justify-between mb-2">
                <div>
                  <label class="text-sm theme-text-primary">Trigger Delay</label>
                  <p class="text-xs theme-text-muted mt-0.5">
                    Time to wait after typing stops before requesting suggestions
                  </p>
                </div>
                <span class="text-sm theme-text-secondary font-mono"
                  >{{ form.ai.autocomplete.triggerDelay }}ms</span
                >
              </div>
              <input
                v-model.number="form.ai.autocomplete.triggerDelay"
                type="range"
                min="100"
                max="1000"
                step="50"
                :disabled="!form.ai.autocomplete.enabled"
                class="w-full h-2 theme-bg-tertiary rounded-lg appearance-none cursor-pointer accent-[var(--accent-color)] focus:outline-none focus:ring-0 border-0 focus:border-0 disabled:opacity-50 disabled:cursor-not-allowed"
                style="-webkit-appearance: none; outline: none"
              />
              <div class="flex justify-between text-[10px] theme-text-muted mt-1 px-[2px]">
                <span>100ms</span>
                <span>1000ms</span>
              </div>
            </div>

            <!-- Context lines slider -->
            <div class="py-2">
              <div class="flex items-center justify-between mb-2">
                <div>
                  <label class="text-sm theme-text-primary">Context Lines</label>
                  <p class="text-xs theme-text-muted mt-0.5">
                    Lines of surrounding code to send for context
                  </p>
                </div>
                <span class="text-sm theme-text-secondary font-mono">{{
                  form.ai.autocomplete.contextLines
                }}</span>
              </div>
              <input
                v-model.number="form.ai.autocomplete.contextLines"
                type="range"
                min="10"
                max="200"
                step="10"
                :disabled="!form.ai.autocomplete.enabled"
                class="w-full h-2 theme-bg-tertiary rounded-lg appearance-none cursor-pointer accent-[var(--accent-color)] focus:outline-none focus:ring-0 border-0 focus:border-0 disabled:opacity-50 disabled:cursor-not-allowed"
                style="-webkit-appearance: none; outline: none"
              />
              <div class="flex justify-between text-[10px] theme-text-muted mt-1 px-[2px]">
                <span>10</span>
                <span>200</span>
              </div>
            </div>

            <!-- Model override -->
            <div class="flex items-center justify-between py-2">
              <div>
                <label class="text-sm theme-text-primary">Completion Model</label>
                <p class="text-xs theme-text-muted mt-0.5">
                  Fast model recommended for quick responses
                </p>
              </div>
              <div class="flex items-center gap-2">
                <Loader2
                  v-if="isLoadingModels"
                  class="w-4 h-4 animate-spin theme-text-muted"
                />
                <select
                  v-model="form.ai.autocomplete.model"
                  :disabled="
                    !form.ai.autocomplete.enabled ||
                    (isLoadingModels || availableAutocompleteModels.length === 0)
                  "
                  class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <option value="">Default ({{ defaultFastModel }})</option>
                  <option
                    v-if="availableAutocompleteModels.length === 0 && !isLoadingModels"
                    value=""
                    disabled
                  >
                    No models found
                  </option>
                  <option
                    v-for="model in availableAutocompleteModels"
                    :key="model.id"
                    :value="model.id"
                  >
                    {{ model.displayName || model.id }}
                  </option>
                </select>
              </div>
            </div>

            <!-- Max tokens slider -->
            <div class="py-2">
              <div class="flex items-center justify-between mb-2">
                <div>
                  <label class="text-sm theme-text-primary">Max Tokens</label>
                  <p class="text-xs theme-text-muted mt-0.5">
                    Maximum length of completion suggestions
                  </p>
                </div>
                <span class="text-sm theme-text-secondary font-mono">{{
                  form.ai.autocomplete.maxTokens
                }}</span>
              </div>
              <input
                v-model.number="form.ai.autocomplete.maxTokens"
                type="range"
                min="64"
                max="512"
                step="32"
                :disabled="!form.ai.autocomplete.enabled"
                class="w-full h-2 theme-bg-tertiary rounded-lg appearance-none cursor-pointer accent-[var(--accent-color)] focus:outline-none focus:ring-0 border-0 focus:border-0 disabled:opacity-50 disabled:cursor-not-allowed"
                style="-webkit-appearance: none; outline: none"
              />
              <div class="flex justify-between text-[10px] theme-text-muted mt-1 px-[2px]">
                <span>64</span>
                <span>512</span>
              </div>
            </div>
          </div>
        </div>

        <!-- Prompt Sub-tab -->
        <div v-if="activeAISubTab === 'prompt'" class="space-y-4">
          <div>
            <div class="flex items-center justify-between mb-2">
              <div>
                <label class="text-sm theme-text-primary">Laravel Context Prompt</label>
                <p class="text-xs theme-text-muted mt-0.5">
                  This prompt is used for both AI chat and code autocomplete to provide Laravel
                  context
                </p>
              </div>
              <button
                @click="resetBasePrompt"
                class="text-xs theme-text-muted hover:theme-text-primary px-2 py-1 rounded hover:theme-bg-hover transition-colors"
              >
                Reset to default
              </button>
            </div>
            <textarea
              v-model="form.ai.basePrompt"
              rows="16"
              class="w-full px-3 py-2 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono resize-none"
              placeholder="Enter your custom Laravel context prompt..."
            ></textarea>
            <p class="text-xs theme-text-muted mt-2">
              Use markdown formatting. Include rules, patterns, and examples to guide the AI.
            </p>
          </div>
        </div>
      </div>

      <!-- Docker Tab -->
      <div v-if="activeTab === 'docker'" class="space-y-4">
        <!-- Loading state -->
        <div v-if="isDetectingDocker" class="flex items-center justify-center py-8">
          <Loader2 class="w-5 h-5 animate-spin theme-text-muted" />
          <span class="ml-2 text-sm theme-text-muted">Detecting Docker configuration...</span>
        </div>

        <!-- No project selected -->
        <div v-else-if="!projectStore.activeProject" class="py-8 text-center">
          <FolderOpen class="w-8 h-8 mx-auto theme-text-muted mb-2" />
          <p class="text-sm theme-text-muted">No project selected</p>
          <p class="text-xs theme-text-muted mt-1">
            Select a project to configure its execution environment
          </p>
        </div>

        <!-- Docker settings content -->
        <template v-else>
          <!-- Project info header -->
          <div class="flex items-center gap-3 py-2 border-b theme-border pb-3 mb-3">
            <SlidersHorizontal class="w-6 h-6" />
            <div class="flex-1 min-w-0">
              <p class="text-sm font-medium theme-text-primary truncate">
                {{ projectStore.activeProject.name }}
              </p>
              <p class="text-xs theme-text-muted truncate">{{ projectStore.activeProject.path }}</p>
            </div>
          </div>

          <!-- Detection info banner -->
          <div
            v-if="dockerDetection && (dockerDetection.hasSail || dockerDetection.hasDockerCompose)"
            class="flex items-start gap-2 p-3 rounded-lg theme-bg-tertiary border theme-border"
          >
            <AlertCircle class="w-4 h-4 theme-accent-text flex-shrink-0 mt-0.5" />
            <div class="text-xs theme-text-secondary">
              <span v-if="dockerDetection.hasSail" class="font-medium">Laravel Sail detected</span>
              <span v-else-if="dockerDetection.hasDockerCompose" class="font-medium"
                >Docker Compose detected</span
              >
              <span v-if="dockerDetection.defaultService">
                (service: {{ dockerDetection.defaultService }})</span
              >
            </div>
          </div>

          <!-- Execution Mode Section -->
          <div class="py-2">
            <label class="text-sm font-medium theme-text-primary block mb-3"
              >Execution Environment</label
            >

            <!-- Segmented mode selector -->
            <div class="flex gap-1 p-1 rounded-lg theme-bg-primary border theme-border">
              <button
                v-for="mode in dockerModes"
                :key="mode.id"
                type="button"
                :title="mode.label"
                class="flex flex-1 items-center justify-center gap-1.5 px-2 py-2 text-sm rounded-md transition-colors"
                :class="
                  dockerExecutionMode === mode.id
                    ? 'theme-accent-bg font-medium'
                    : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
                "
                :style="dockerExecutionMode === mode.id ? { color: 'var(--accent-text)' } : {}"
                @click="dockerExecutionMode = mode.id"
              >
                <img v-if="mode.img" :src="mode.img" alt="" class="w-4 h-4 flex-shrink-0" />
                <component v-else :is="mode.icon" class="w-4 h-4 flex-shrink-0" />
                <span v-if="!dockerModeIconOnly" class="truncate">{{ mode.label }}</span>
              </button>
            </div>

            <!-- Active mode hint -->
            <p class="flex items-center gap-2 text-xs theme-text-secondary mt-3">
              <img
                v-if="activeDockerMode.img"
                :src="activeDockerMode.img"
                alt=""
                class="w-3.5 h-3.5 flex-shrink-0"
              />
              <component v-else :is="activeDockerMode.icon" class="w-3.5 h-3.5 flex-shrink-0" />
              <span>{{ activeDockerMode.hint }}</span>
            </p>
          </div>

          <!-- Service/Container Configuration -->
          <div
            v-if="dockerExecutionMode !== 'local' && dockerExecutionMode !== 'sail'"
            class="space-y-3 pt-2 border-t theme-border"
          >
            <!-- Docker Compose configuration -->
            <template v-if="dockerExecutionMode === 'docker-compose'">
              <div class="flex items-center justify-between py-2">
                <div>
                  <label class="text-sm theme-text-primary">Compose File</label>
                  <p class="text-xs theme-text-muted mt-0.5">Path to docker-compose.yml</p>
                </div>
                <input
                  v-model="dockerComposePath"
                  type="text"
                  placeholder="docker-compose.yml"
                  class="w-48 px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none"
                />
              </div>

              <!-- Only show service dropdown if there are multiple services -->
              <div
                v-if="availableDockerServices.length > 1"
                class="flex items-center justify-between py-2"
              >
                <div>
                  <label class="text-sm theme-text-primary">Service Name</label>
                  <p class="text-xs theme-text-muted mt-0.5">
                    Container service to run commands in
                  </p>
                </div>
                <select
                  v-model="dockerComposeService"
                  class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
                >
                  <option
                    v-for="service in availableDockerServices"
                    :key="service"
                    :value="service"
                  >
                    {{ service }}
                  </option>
                </select>
              </div>
            </template>

            <!-- Plain Docker configuration -->
            <div
              v-if="dockerExecutionMode === 'docker'"
              class="flex items-center justify-between py-2"
            >
              <div>
                <label class="text-sm theme-text-primary">Container Name</label>
                <p class="text-xs theme-text-muted mt-0.5">Docker container name or ID</p>
              </div>
              <input
                v-model="dockerContainerName"
                type="text"
                placeholder="my-laravel-container"
                class="w-48 px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none"
              />
            </div>

            <!-- Advanced options for Docker Compose and plain Docker -->
            <template
              v-if="dockerExecutionMode === 'docker-compose' || dockerExecutionMode === 'docker'"
            >
              <details class="pt-2">
                <summary class="text-xs theme-text-muted cursor-pointer hover:theme-text-secondary">
                  Advanced Options
                </summary>
                <div class="mt-3 space-y-3 pl-2">
                  <div class="flex items-center justify-between py-1">
                    <div>
                      <label class="text-sm theme-text-primary">PHP Path</label>
                      <p class="text-xs theme-text-muted mt-0.5">Path to PHP inside container</p>
                    </div>
                    <input
                      v-model="dockerPhpPath"
                      type="text"
                      placeholder="php"
                      class="w-32 px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none"
                    />
                  </div>

                  <div class="flex items-center justify-between py-1">
                    <div>
                      <label class="text-sm theme-text-primary">Working Directory</label>
                      <p class="text-xs theme-text-muted mt-0.5">Project path inside container</p>
                    </div>
                    <input
                      v-model="dockerWorkDir"
                      type="text"
                      placeholder="/var/www/html"
                      class="w-40 px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none"
                    />
                  </div>
                </div>
              </details>
            </template>
          </div>

          <!-- Database Connection Overrides -->
          <div class="space-y-3 pt-3 border-t theme-border">
            <div>
              <label class="text-sm font-medium theme-text-primary block mb-1"
                >Database Connection</label
              >
              <p class="text-xs theme-text-muted">
                Override database host/port when your database runs in Docker on a non-standard port
              </p>
            </div>

            <div class="grid grid-cols-2 gap-3">
              <div>
                <label class="block text-xs font-medium theme-text-muted mb-1">DB Host</label>
                <input
                  v-model="dockerDbHost"
                  type="text"
                  placeholder="127.0.0.1"
                  class="w-full px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
                />
              </div>
              <div>
                <label class="block text-xs font-medium theme-text-muted mb-1">DB Port</label>
                <input
                  v-model.number="dockerDbPort"
                  type="number"
                  placeholder="3306"
                  min="1"
                  max="65535"
                  class="w-full px-2 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
                />
              </div>
            </div>

            <p class="text-xs theme-text-muted">
              Leave empty to use values from your project's <code class="font-mono">.env</code> file
            </p>
          </div>

          <!-- Test result -->
          <div v-if="dockerTestResult" class="py-2">
            <div
              class="flex items-start gap-2 p-3 rounded-lg"
              :class="
                dockerTestResult.success
                  ? 'bg-green-500/10 border border-green-500/30'
                  : 'bg-red-500/10 border border-red-500/30'
              "
            >
              <Check
                v-if="dockerTestResult.success"
                class="w-4 h-4 text-green-500 flex-shrink-0 mt-0.5"
              />
              <X v-else class="w-4 h-4 text-red-500 flex-shrink-0 mt-0.5" />
              <div class="flex-1">
                <p v-if="dockerTestResult.success" class="text-sm text-green-500">
                  Connection successful
                </p>
                <p v-else class="text-sm text-red-500">
                  {{ dockerTestResult.error || 'Connection failed' }}
                </p>
                <p v-if="dockerTestResult.phpVersion" class="text-xs theme-text-muted mt-1">
                  PHP {{ dockerTestResult.phpVersion }}
                  <span v-if="dockerTestResult.laravelVersion">
                    • Laravel {{ dockerTestResult.laravelVersion }}</span
                  >
                </p>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex items-center justify-end gap-2 pt-3 border-t theme-border">
            <button
              @click="testDockerConnection"
              :disabled="isTestingDockerConnection"
              class="flex items-center gap-2 px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded hover:theme-bg-hover transition-colors disabled:opacity-50"
            >
              <Loader2 v-if="isTestingDockerConnection" class="w-4 h-4 animate-spin" />
              <Sparkles v-else class="w-4 h-4" />
              {{ isTestingDockerConnection ? 'Testing...' : 'Test Connection' }}
            </button>
            <button
              @click="saveDockerSettings"
              :disabled="isSavingDocker"
              class="px-4 py-1.5 text-sm font-medium theme-accent-bg rounded transition-colors disabled:opacity-50"
              style="color: var(--accent-text)"
            >
              {{ isSavingDocker ? 'Saving...' : 'Save Docker Settings' }}
            </button>
          </div>
        </template>
      </div>
    </div>

    <template #footer>
      <div class="flex flex-1 items-center justify-between py-1.5">
        <button
          @click="handleReset"
          class="flex items-center gap-1.5 px-3 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
        >
          <RefreshCw class="w-3.5 h-3.5" />
          Reset to defaults
        </button>
        <div class="flex items-center gap-2">
          <button
            @click="handleClose"
            class="px-4 py-1.5 text-sm theme-text-secondary hover:theme-text-primary hover:theme-bg-hover rounded transition-colors"
          >
            Cancel
          </button>
          <button
            @click="handleSave"
            :disabled="isSaving"
            class="px-4 py-1.5 text-sm font-medium theme-accent-bg rounded transition-colors disabled:opacity-50"
            style="color: var(--accent-text)"
          >
            {{ isSaving ? 'Saving...' : 'Save' }}
          </button>
        </div>
      </div>
    </template>
  </BaseModal>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, computed } from 'vue'
import { Bug, Code, Sparkles, RefreshCw, Eye, EyeOff, Check, X, Loader2, SlidersHorizontal, FileText } from 'lucide-vue-next'
import Modal from '../UI/Modal.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { AI_MODEL_OPTIONS, AI_PROVIDER_OPTIONS, AI_AUTOCOMPLETE_MODEL_DEFAULTS } from '@shared/types'
import type { AISettings, AIAutocompleteSettings } from '@shared/types'

const settingsStore = useSettingsStore()

// Tab configuration
type TabId = 'debugger' | 'editor' | 'ai'
const activeTab = ref<TabId>('debugger')

const tabs = [
  { id: 'debugger' as TabId, label: 'Debugger', icon: Bug },
  { id: 'editor' as TabId, label: 'Editor', icon: Code },
  { id: 'ai' as TabId, label: 'AI', icon: Sparkles }
]

// Watch for initialTab from store to open on correct tab
watch(
  () => settingsStore.showModal,
  (isOpen) => {
    if (isOpen && settingsStore.initialTab) {
      activeTab.value = settingsStore.initialTab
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
  basePrompt: defaultBasePrompt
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
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'dark' as 'dark' | 'light',
  ai: { ...defaultAISettings }
}

// Available font options
const fontOptions = ['Menlo', 'SF Mono', 'Monaco', 'Geist Mono', 'Fira Code', 'JetBrains Mono']

// Local form state (to allow editing without immediately saving)
const form = ref({ ...defaultForm })

// API key visibility toggles
const showOpenAIKey = ref(false)
const showAnthropicKey = ref(false)
const showGoogleKey = ref(false)

// Connection test state
const isTestingConnection = ref(false)
const connectionTestResult = ref<{ success: boolean; error?: string } | null>(null)

const isSaving = ref(false)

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
    }
  }
  // Reset connection test when syncing
  connectionTestResult.value = null
}

// Reset base prompt to default
function resetBasePrompt() {
  form.value.ai.basePrompt = defaultBasePrompt
}

// Available models for current provider
const availableModels = computed(() => {
  return AI_MODEL_OPTIONS[form.value.ai.provider] || []
})

// Available autocomplete models (all models from current provider)
const availableAutocompleteModels = computed(() => {
  return AI_MODEL_OPTIONS[form.value.ai.provider] || []
})

// Default fast model for autocomplete (varies by provider)
const defaultFastModel = computed(() => {
  return AI_AUTOCOMPLETE_MODEL_DEFAULTS[form.value.ai.provider] || ''
})

// Reset model when provider changes
watch(
  () => form.value.ai.provider,
  (newProvider) => {
    const models = AI_MODEL_OPTIONS[newProvider]
    if (models && !models.includes(form.value.ai.model)) {
      form.value.ai.model = models[0]
    }
    // Reset connection test result when provider changes
    connectionTestResult.value = null
  }
)

// Test AI connection
async function testConnection() {
  isTestingConnection.value = true
  connectionTestResult.value = null

  try {
    // Save current settings first so the test uses them
    await settingsStore.updateSettings(form.value)
    const result = await window.electronAPI.aiTestConnection()
    connectionTestResult.value = result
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
    }
  }
)

onMounted(async () => {
  await settingsStore.loadSettings()
  syncFormWithSettings()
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
  <Modal title="Preferences" :show="settingsStore.showModal" @close="handleClose">
    <!-- Tabs -->
    <template #tabs>
      <div class="flex gap-1 px-4 pb-3 border-b theme-border">
        <button
          v-for="tab in tabs"
          :key="tab.id"
          @click="activeTab = tab.id"
          class="flex items-center gap-2 px-3 py-1.5 text-sm rounded transition-colors"
          :class="
            activeTab === tab.id
              ? 'theme-accent-bg'
              : 'theme-text-muted hover:theme-text-primary hover:theme-bg-hover'
          "
          :style="activeTab === tab.id ? { color: 'var(--accent-text)' } : {}"
        >
          <component :is="tab.icon" class="w-4 h-4" />
          {{ tab.label }}
        </button>
      </div>
    </template>

    <div class="space-y-4">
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
          <input
            v-model="form.ai.ollamaBaseUrl"
            type="text"
            placeholder="http://localhost:11434"
            class="w-full px-3 py-2 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none font-mono"
          />
        </div>

        <!-- Model selection -->
        <div class="flex items-center justify-between py-2">
          <div>
            <label class="text-sm theme-text-primary">Model</label>
            <p class="text-xs theme-text-muted mt-0.5">AI model to use</p>
          </div>
          <select
            v-model="form.ai.model"
            class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer"
          >
            <option v-for="model in availableModels" :key="model" :value="model">
              {{ model }}
            </option>
          </select>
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
        <div class="border-t theme-border pt-4 mt-4">
          <h3 class="text-sm font-medium theme-text-primary mb-3">Code Autocomplete</h3>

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
              <span class="text-sm theme-text-secondary font-mono"
                >{{ form.ai.autocomplete.contextLines }}</span
              >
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
            <select
              v-model="form.ai.autocomplete.model"
              :disabled="!form.ai.autocomplete.enabled"
              class="px-3 py-1.5 text-sm theme-bg-tertiary border theme-border rounded theme-text-primary focus:border-[var(--accent-color)] focus:outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <option value="">Default ({{ defaultFastModel }})</option>
              <option v-for="model in availableAutocompleteModels" :key="model" :value="model">
                {{ model }}
              </option>
            </select>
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
              <span class="text-sm theme-text-secondary font-mono"
                >{{ form.ai.autocomplete.maxTokens }}</span
              >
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
                  This prompt is used for both AI chat and code autocomplete to provide Laravel context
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
    </div>

    <template #footer>
      <div class="flex items-center justify-between">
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
  </Modal>
</template>

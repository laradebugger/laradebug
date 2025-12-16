<script setup lang="ts">
import { ref, watch, onMounted, computed } from 'vue'
import { Bug, Code, Sparkles, RefreshCw, Eye, EyeOff, Check, X, Loader2 } from 'lucide-vue-next'
import Modal from '../UI/Modal.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import type { AIProvider, AISettings } from '@shared/types'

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

// Default AI settings
const defaultAISettings: AISettings = {
  enabled: false,
  provider: 'openai',
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'gpt-4o'
}

// Default form values
const defaultForm = {
  rayAutoStart: true,
  rayPort: 23517,
  defaultTimeout: 30000,
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'dark' as 'dark' | 'light',
  ai: { ...defaultAISettings }
}

// Available font options
const fontOptions = ['Menlo', 'SF Mono', 'Monaco', 'Geist Mono', 'Fira Code', 'JetBrains Mono']

// AI Provider options
const providerOptions: { value: AIProvider; label: string }[] = [
  { value: 'openai', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google Gemini' },
  { value: 'ollama', label: 'Ollama (Local)' }
]

// Model options per provider
const modelOptions: Record<AIProvider, string[]> = {
  openai: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo', 'gpt-3.5-turbo'],
  anthropic: [
    'claude-opus-4-5-20251101',
    'claude-sonnet-4-20250514',
    'claude-3-5-sonnet-20241022',
    'claude-3-5-haiku-20241022'
  ],
  google: [
    'gemini-3-pro-preview',
    'gemini-2.5-pro',
    'gemini-2.5-flash',
    'gemini-2.5-flash-lite',
    'gemini-2.0-flash',
    'gemini-2.0-flash-lite',
    'gemini-1.5-pro',
    'gemini-1.5-flash'
  ],
  ollama: [
    'devstral-2',
    'devstral',
    'devstral-small',
    'deepseek-coder-v2',
    'deepseek-r1',
    'qwen2.5-coder',
    'llama3.2',
    'llama3.1',
    'codellama',
    'mistral',
    'mixtral'
  ]
}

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
    ai: { ...defaultAISettings, ...settings.ai }
  }
  // Reset connection test when syncing
  connectionTestResult.value = null
}

// Available models for current provider
const availableModels = computed(() => {
  return modelOptions[form.value.ai.provider] || []
})

// Reset model when provider changes
watch(
  () => form.value.ai.provider,
  (newProvider) => {
    const models = modelOptions[newProvider]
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
            <option v-for="opt in providerOptions" :key="opt.value" :value="opt.value">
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

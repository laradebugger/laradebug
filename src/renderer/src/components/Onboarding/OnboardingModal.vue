<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useTheme } from '../../composables/useTheme'
import BaseModal from '../UI/BaseModal.vue'
import {
  AlertTriangle,
  AlertCircle,
  Sun,
  Moon,
  Sparkles,
  Check,
  Loader2,
  X,
  RefreshCw
} from 'lucide-vue-next'
import { AI_MODEL_OPTIONS, EXTERNAL_EDITOR_OPTIONS } from '@shared/types'
import type { AIProvider, AIModelInfo, ExternalEditor } from '@shared/types'
import { appThemes } from '../../themes/app'

// The theme cards preview each theme in its own colours, whichever theme is showing now
const previews = appThemes

defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  complete: []
}>()

const settingsStore = useSettingsStore()
const { applyTheme } = useTheme()

// Form state
const currentStep = ref(1)
const totalSteps = 5
const selectedTheme = ref<'dark' | 'light'>(settingsStore.settings.theme || 'dark')
const selectedEditor = ref<ExternalEditor>(settingsStore.settings.externalEditor || 'vscode')
const customEditorCommand = ref(settingsStore.settings.externalEditorCustomCommand || '')
const aiEnabled = ref(settingsStore.settings.ai?.enabled ?? false)
const aiProvider = ref<AIProvider>(settingsStore.settings.ai?.provider || 'anthropic')
const anthropicApiKey = ref(settingsStore.settings.ai?.anthropicApiKey || '')
const openaiApiKey = ref(settingsStore.settings.ai?.openaiApiKey || '')
const googleApiKey = ref(settingsStore.settings.ai?.googleApiKey || '')
const ollamaBaseUrl = ref(settingsStore.settings.ai?.ollamaBaseUrl || 'http://localhost:11434')

const aiModel = ref(settingsStore.settings.ai?.model || AI_MODEL_OPTIONS[aiProvider.value][0])

// Dynamic model list state
const providerModels = ref<AIModelInfo[]>([])
const isLoadingModels = ref(false)
const modelFetchError = ref<string | null>(null)
const modelsFetchedFromApi = ref(false)

// Claude Code status
const claudeCodeStatus = ref<{ installed: boolean; authenticated: boolean } | null>(null)
const isCheckingClaudeCode = ref(false)

// Whether the current provider has an API key entered
const hasApiKey = computed(() => {
  const p = aiProvider.value
  if (p === 'ollama') return true
  if (p === 'claude-code') return claudeCodeStatus.value?.authenticated ?? false
  const keyMap: Record<string, string> = {
    openai: openaiApiKey.value,
    anthropic: anthropicApiKey.value,
    google: googleApiKey.value
  }
  return !!keyMap[p]
})

// Map raw API errors to user-friendly messages
function friendlyError(error: string): string {
  const lower = error.toLowerCase()
  if (lower.includes('credit balance') || lower.includes('insufficient_quota') || lower.includes('billing'))
    return 'Insufficient API credits. Please check your billing.'
  if (lower.includes('invalid api key') || lower.includes('invalid x-api-key') || lower.includes('incorrect api key'))
    return 'Invalid API key. Please double-check and try again.'
  if (lower.includes('401') || lower.includes('authentication'))
    return 'Authentication failed. Please verify your API key.'
  if (lower.includes('429') || lower.includes('rate limit'))
    return 'Rate limited. Please wait a moment and try again.'
  if (lower.includes('timeout') || lower.includes('timed out'))
    return 'Connection timed out. Please check your network.'
  if (lower.includes('econnrefused') || lower.includes('fetch failed') || lower.includes('network'))
    return 'Could not reach the server. Check your network connection.'
  return error
}

// Save current AI settings temporarily so main process can use the API key
async function saveCurrentAISettings() {
  await settingsStore.updateSettings({
    ai: {
      ...settingsStore.settings.ai,
      enabled: aiEnabled.value,
      provider: aiProvider.value,
      model: aiModel.value,
      anthropicApiKey: anthropicApiKey.value || undefined,
      openaiApiKey: openaiApiKey.value || undefined,
      googleApiKey: googleApiKey.value || undefined,
      ollamaBaseUrl: ollamaBaseUrl.value
    }
  })
}

// Fetch models for the current provider
async function fetchModels(provider?: AIProvider, forceRefresh = false) {
  const p = provider || aiProvider.value
  isLoadingModels.value = true
  modelFetchError.value = null
  modelsFetchedFromApi.value = false

  // Claude Code uses CLI auth, check status
  if (p === 'claude-code') {
    isCheckingClaudeCode.value = true
    try {
      claudeCodeStatus.value = await window.electronAPI.aiCheckClaudeCodeStatus()
    } catch {
      claudeCodeStatus.value = { installed: false, authenticated: false }
    }
    isCheckingClaudeCode.value = false
    providerModels.value = AI_MODEL_OPTIONS['claude-code'].map((id) => ({ id }))
    isLoadingModels.value = false
    if (!claudeCodeStatus.value.installed) {
      modelFetchError.value = 'Claude Code CLI is not installed'
    } else if (!claudeCodeStatus.value.authenticated) {
      modelFetchError.value = 'Not authenticated. Run "claude" in your terminal to log in.'
    }
    return
  }

  // Check if API key exists for non-Ollama providers
  if (p !== 'ollama') {
    const keyMap: Record<string, string> = {
      openai: openaiApiKey.value,
      anthropic: anthropicApiKey.value,
      google: googleApiKey.value
    }
    if (!keyMap[p]) {
      providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
      isLoadingModels.value = false
      return
    }
  }

  try {
    // Save settings first so main process has the API key
    await saveCurrentAISettings()
    const result = await window.electronAPI.aiGetModels(p, forceRefresh)
    if (result.available && result.models.length > 0) {
      providerModels.value = result.models
      modelsFetchedFromApi.value = true
      if (!result.models.some((m) => m.id === aiModel.value)) {
        aiModel.value = result.models[0].id
      }
    } else if (result.error) {
      modelFetchError.value = friendlyError(result.error)
      providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
    } else {
      modelFetchError.value =
        p === 'ollama' ? 'No models installed. Run: ollama pull <model>' : null
      providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
    }
  } catch (error) {
    modelFetchError.value = friendlyError(
      error instanceof Error ? error.message : 'Failed to fetch models'
    )
    providerModels.value = AI_MODEL_OPTIONS[p].map((id) => ({ id }))
  } finally {
    isLoadingModels.value = false
  }
}

// Available models for current provider
const availableModels = computed<AIModelInfo[]>(() => {
  return providerModels.value.length > 0
    ? providerModels.value
    : AI_MODEL_OPTIONS[aiProvider.value].map((id) => ({ id }))
})

// Reset model when provider changes
watch(aiProvider, (newProvider) => {
  connectionTestResult.value = null
  fetchModels(newProvider)
})

// Auto-fetch models when API key changes (debounced)
let apiKeyFetchTimeout: ReturnType<typeof setTimeout> | null = null
watch(
  () => [openaiApiKey.value, anthropicApiKey.value, googleApiKey.value],
  () => {
    if (apiKeyFetchTimeout) clearTimeout(apiKeyFetchTimeout)
    if (hasApiKey.value && !modelsFetchedFromApi.value) {
      apiKeyFetchTimeout = setTimeout(() => {
        fetchModels()
      }, 800)
    }
  }
)

// Refetch Ollama models when base URL changes (debounced)
let ollamaUrlTimeout: ReturnType<typeof setTimeout> | null = null
watch(ollamaBaseUrl, () => {
  if (aiProvider.value === 'ollama') {
    if (ollamaUrlTimeout) clearTimeout(ollamaUrlTimeout)
    ollamaUrlTimeout = setTimeout(() => {
      fetchModels()
    }, 500)
  }
})

// Connection test state
const isTestingConnection = ref(false)
const connectionTestResult = ref<{ success: boolean; error?: string } | null>(null)

// Progress dots
const progressDots = computed(() => {
  return Array.from({ length: totalSteps }, (_, i) => ({
    active: i + 1 <= currentStep.value
  }))
})

// Navigation
function nextStep() {
  if (currentStep.value < totalSteps) {
    currentStep.value++
  }
}

function prevStep() {
  if (currentStep.value > 1) {
    currentStep.value--
  }
}

// Theme selection
function selectTheme(theme: 'dark' | 'light') {
  selectedTheme.value = theme
  // Apply theme immediately for visual feedback
  applyTheme(theme)
}

// Test AI connection
async function testConnection() {
  isTestingConnection.value = true
  connectionTestResult.value = null

  try {
    await saveCurrentAISettings()
    const result = await window.electronAPI.aiTestConnection()
    if (result.error) {
      result.error = friendlyError(result.error)
    }
    connectionTestResult.value = result
  } catch (error) {
    connectionTestResult.value = {
      success: false,
      error: friendlyError(error instanceof Error ? error.message : 'Connection failed')
    }
  } finally {
    isTestingConnection.value = false
  }
}

// Skip onboarding
async function skipOnboarding() {
  await settingsStore.updateSettings({
    onboardingComplete: true
  })
  emit('complete')
}

// Complete onboarding
async function completeOnboarding() {
  await settingsStore.updateSettings({
    theme: selectedTheme.value,
    externalEditor: selectedEditor.value,
    externalEditorCustomCommand: customEditorCommand.value,
    ai: {
      ...settingsStore.settings.ai,
      enabled: aiEnabled.value,
      provider: aiProvider.value,
      model: aiModel.value,
      anthropicApiKey: anthropicApiKey.value || undefined,
      openaiApiKey: openaiApiKey.value || undefined,
      googleApiKey: googleApiKey.value || undefined,
      ollamaBaseUrl: ollamaBaseUrl.value
    },
    onboardingComplete: true
  })
  emit('complete')
}
</script>

<template>
  <BaseModal :open="show" title="Welcome" size="md" :closable="false">
    <template #header>
      <button
        v-if="currentStep < totalSteps"
        @click="skipOnboarding"
        class="ml-auto text-[11px] theme-text-muted hover:theme-text-secondary transition-colors"
      >
        Skip
      </button>
    </template>
          <!-- Progress dots -->
          <div class="flex justify-center gap-2 pt-6">
            <div
              v-for="(dot, i) in progressDots"
              :key="i"
              class="w-2 h-2 rounded-full transition-all duration-300"
              :class="dot.active ? 'theme-accent-bg scale-110' : 'theme-bg-tertiary'"
            />
          </div>

          <!-- Content -->
          <div class="p-8">
            <!-- Step 1: Welcome -->
            <Transition name="step" mode="out-in">
              <div v-if="currentStep === 1" key="step1" class="text-center">
                <div class="mb-6">
                  <div
                    class="w-16 h-16 mx-auto mb-4 rounded-2xl theme-accent-bg flex items-center justify-center"
                  >
                    <span class="text-3xl font-bold theme-accent-text">L</span>
                  </div>
                  <h1 class="text-2xl font-bold theme-text-primary mb-2">Welcome to Laradebug</h1>
                  <p class="theme-text-secondary">A powerful Laravel Tinker desktop companion</p>
                </div>

                <!-- Warning box -->
                <div
                  class="theme-warn-soft border theme-warn-line rounded-lg p-4 text-left mb-8"
                >
                  <div class="flex gap-3">
                    <AlertTriangle class="w-5 h-5 theme-warn flex-shrink-0 mt-0.5" />
                    <div>
                      <h3 class="font-semibold theme-text-primary mb-2">Important</h3>
                      <ul class="text-sm theme-text-secondary space-y-1.5">
                        <li>This tool executes real PHP code against your Laravel application</li>
                        <li>Database changes are permanent - no automatic rollbacks</li>
                        <li>Always use a development or test database</li>
                      </ul>
                    </div>
                  </div>
                </div>

                <button @click="nextStep" class="btn btn-primary w-full">Get Started</button>
              </div>

              <!-- Step 2: Theme -->
              <div v-else-if="currentStep === 2" key="step2">
                <div class="text-center mb-6">
                  <h2 class="text-xl font-bold theme-text-primary mb-2">Choose your theme</h2>
                  <p class="theme-text-secondary text-sm">Select your preferred appearance</p>
                </div>

                <div class="grid grid-cols-2 gap-4 mb-8">
                  <!-- Light theme card -->
                  <button
                    @click="selectTheme('light')"
                    class="p-3 rounded-xl border-2 transition-all duration-200 text-left"
                    :class="
                      selectedTheme === 'light'
                        ? 'theme-edge-focus theme-accent-soft'
                        : 'theme-border hover:theme-edge'
                    "
                  >
                    <div class="rounded-lg overflow-hidden mb-3 border theme-border">
                      <!-- Light theme preview -->
                      <div class="p-2" :style="{ background: previews.light.bgSecondary }">
                        <div class="flex gap-1 mb-2">
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.light.error }" />
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.light.warning }" />
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.light.success }" />
                        </div>
                        <div class="rounded p-2 space-y-1" :style="{ background: previews.light.bgPrimary }">
                          <div class="h-1.5 rounded w-12" :style="{ background: previews.light.query }" />
                          <div class="h-1.5 rounded w-20" :style="{ background: previews.light.bgActive }" />
                          <div class="h-1.5 rounded w-16" :style="{ background: previews.light.accent }" />
                        </div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2">
                      <Sun class="w-4 h-4 theme-text-secondary" />
                      <span class="font-medium theme-text-primary">Light</span>
                      <Check
                        v-if="selectedTheme === 'light'"
                        class="w-4 h-4 theme-accent ml-auto"
                      />
                    </div>
                  </button>

                  <!-- Dark theme card -->
                  <button
                    @click="selectTheme('dark')"
                    class="p-3 rounded-xl border-2 transition-all duration-200 text-left"
                    :class="
                      selectedTheme === 'dark'
                        ? 'theme-edge-focus theme-accent-soft'
                        : 'theme-border hover:theme-edge'
                    "
                  >
                    <div class="rounded-lg overflow-hidden mb-3 border theme-border">
                      <!-- Dark theme preview -->
                      <div class="p-2" :style="{ background: previews.dark.bgSecondary }">
                        <div class="flex gap-1 mb-2">
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.dark.error }" />
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.dark.warning }" />
                          <div class="w-2 h-2 rounded-full" :style="{ background: previews.dark.success }" />
                        </div>
                        <div class="rounded p-2 space-y-1" :style="{ background: previews.dark.bgPrimary }">
                          <div class="h-1.5 rounded w-12" :style="{ background: previews.dark.query }" />
                          <div class="h-1.5 rounded w-20" :style="{ background: previews.dark.bgActive }" />
                          <div class="h-1.5 rounded w-16" :style="{ background: previews.dark.accent }" />
                        </div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2">
                      <Moon class="w-4 h-4 theme-text-secondary" />
                      <span class="font-medium theme-text-primary">Dark</span>
                      <Check
                        v-if="selectedTheme === 'dark'"
                        class="w-4 h-4 theme-accent ml-auto"
                      />
                    </div>
                  </button>
                </div>

                <div class="flex gap-3">
                  <button @click="prevStep" class="btn btn-secondary flex-1">Back</button>
                  <button @click="nextStep" class="btn btn-primary flex-1">Continue</button>
                </div>
              </div>

              <!-- Step 3: AI -->
              <div v-else-if="currentStep === 3" key="step3">
                <div class="text-center mb-5">
                  <div
                    class="w-12 h-12 mx-auto mb-4 rounded-xl theme-accent-bg flex items-center justify-center"
                  >
                    <Sparkles class="w-6 h-6 theme-accent-text" />
                  </div>
                  <h2 class="text-xl font-bold theme-text-primary mb-2">AI Assistant</h2>
                  <p class="theme-text-secondary text-sm">
                    Get help debugging errors and writing code
                  </p>
                </div>

                <!-- Toggle -->
                <label
                  class="flex items-center justify-between p-4 rounded-xl theme-bg-secondary mb-4 cursor-pointer"
                >
                  <div>
                    <div class="font-medium theme-text-primary">Enable AI Assistant</div>
                    <div class="text-sm theme-text-muted">
                      Help with debugging, code suggestions, and more
                    </div>
                  </div>
                  <div class="relative">
                    <input type="checkbox" v-model="aiEnabled" class="sr-only peer" />
                    <div
                      class="w-11 h-6 theme-bg-active rounded-full peer peer-checked:theme-accent-bg transition-colors"
                    />
                    <div
                      class="absolute left-0.5 top-0.5 w-5 h-5 bg-[var(--text-secondary)] rounded-full transition-transform peer-checked:translate-x-5 peer-checked:theme-accent-text-bg"
                    />
                  </div>
                </label>

                <!-- Provider & API Key (shown when AI is enabled) -->
                <div v-if="aiEnabled" class="space-y-4 mb-4">
                  <!-- Provider selection -->
                  <div>
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >Provider</label
                    >
                    <div class="grid grid-cols-2 gap-2">
                      <button
                        @click="aiProvider = 'anthropic'"
                        class="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
                        :class="
                          aiProvider === 'anthropic'
                            ? 'theme-accent-bg theme-accent-text'
                            : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                        "
                      >
                        <!-- Anthropic logo -->
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            d="M13.827 3.52h3.603L24 20h-3.603l-6.57-16.48zm-7.258 0h3.767L16.906 20h-3.674l-1.343-3.461H5.017l-1.344 3.46H0L6.57 3.522zm4.132 9.959L8.453 7.687 6.205 13.48H10.7z"
                          />
                        </svg>
                        Anthropic
                      </button>
                      <button
                        @click="aiProvider = 'openai'"
                        class="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
                        :class="
                          aiProvider === 'openai'
                            ? 'theme-accent-bg theme-accent-text'
                            : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                        "
                      >
                        <!-- OpenAI logo -->
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            d="M22.282 9.821a5.985 5.985 0 0 0-.516-4.91 6.046 6.046 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a5.985 5.985 0 0 0-3.998 2.9 6.046 6.046 0 0 0 .743 7.097 5.98 5.98 0 0 0 .51 4.911 6.051 6.051 0 0 0 6.515 2.9A5.985 5.985 0 0 0 13.26 24a6.056 6.056 0 0 0 5.772-4.206 5.99 5.99 0 0 0 3.997-2.9 6.056 6.056 0 0 0-.747-7.073zM13.26 22.43a4.476 4.476 0 0 1-2.876-1.04l.141-.081 4.779-2.758a.795.795 0 0 0 .392-.681v-6.737l2.02 1.168a.071.071 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494zM3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085 4.783 2.759a.771.771 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646zM2.34 7.896a4.485 4.485 0 0 1 2.366-1.973V11.6a.766.766 0 0 0 .388.676l5.815 3.355-2.02 1.168a.076.076 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.076.076 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667zm2.01-3.023l-.141-.085-4.774-2.782a.776.776 0 0 0-.785 0L9.409 9.23V6.897a.066.066 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zm-12.64 4.135l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.375-3.453l-.142.08-4.778 2.758a.795.795 0 0 0-.393.681zm1.097-2.365l2.602-1.5 2.607 1.5v2.999l-2.597 1.5-2.607-1.5z"
                          />
                        </svg>
                        OpenAI
                      </button>
                      <button
                        @click="aiProvider = 'google'"
                        class="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
                        :class="
                          aiProvider === 'google'
                            ? 'theme-accent-bg theme-accent-text'
                            : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                        "
                      >
                        <!-- Gemini logo (simplified star) -->
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            d="M12 0L14.59 8.41L23 11L14.59 13.59L12 22L9.41 13.59L1 11L9.41 8.41L12 0Z"
                          />
                        </svg>
                        Google
                      </button>
                      <button
                        @click="aiProvider = 'ollama'"
                        class="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
                        :class="
                          aiProvider === 'ollama'
                            ? 'theme-accent-bg theme-accent-text'
                            : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                        "
                      >
                        <!-- Ollama logo (simplified llama) -->
                        <svg class="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                          <path
                            d="M12 2C8.5 2 6 4.5 5.5 7C4 7.5 3 9 3 11C3 13 4 14.5 5.5 15V19C5.5 20.5 6.5 22 8 22H16C17.5 22 18.5 20.5 18.5 19V15C20 14.5 21 13 21 11C21 9 20 7.5 18.5 7C18 4.5 15.5 2 12 2ZM9 12C9.55 12 10 12.45 10 13C10 13.55 9.55 14 9 14C8.45 14 8 13.55 8 13C8 12.45 8.45 12 9 12ZM15 12C15.55 12 16 12.45 16 13C16 13.55 15.55 14 15 14C14.45 14 14 13.55 14 13C14 12.45 14.45 12 15 12ZM10 16H14C14 17.1 13.1 18 12 18C10.9 18 10 17.1 10 16Z"
                          />
                        </svg>
                        Ollama
                      </button>
                      <button
                        @click="aiProvider = 'claude-code'"
                        class="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all"
                        :class="
                          aiProvider === 'claude-code'
                            ? 'theme-accent-bg theme-accent-text'
                            : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                        "
                      >
                        <Sparkles class="w-4 h-4" />
                        Claude Code
                      </button>
                    </div>
                  </div>

                  <!-- Anthropic API Key -->
                  <div v-if="aiProvider === 'anthropic'">
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >Anthropic API Key</label
                    >
                    <input
                      type="password"
                      v-model="anthropicApiKey"
                      placeholder="sk-ant-..."
                      class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm"
                    />
                    <p class="text-xs theme-text-muted mt-1.5">
                      Get your key at
                      <a
                        href="https://console.anthropic.com"
                        target="_blank"
                        class="theme-info hover:underline"
                        >console.anthropic.com</a
                      >
                    </p>
                  </div>

                  <!-- OpenAI API Key -->
                  <div v-else-if="aiProvider === 'openai'">
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >OpenAI API Key</label
                    >
                    <input
                      type="password"
                      v-model="openaiApiKey"
                      placeholder="sk-..."
                      class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm"
                    />
                    <p class="text-xs theme-text-muted mt-1.5">
                      Get your key at
                      <a
                        href="https://platform.openai.com/api-keys"
                        target="_blank"
                        class="theme-info hover:underline"
                        >platform.openai.com</a
                      >
                    </p>
                  </div>

                  <!-- Google API Key -->
                  <div v-else-if="aiProvider === 'google'">
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >Google AI API Key</label
                    >
                    <input
                      type="password"
                      v-model="googleApiKey"
                      placeholder="AIza..."
                      class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm"
                    />
                    <p class="text-xs theme-text-muted mt-1.5">
                      Get your key at
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        class="theme-info hover:underline"
                        >aistudio.google.com</a
                      >
                    </p>
                  </div>

                  <!-- Ollama Base URL -->
                  <div v-else-if="aiProvider === 'ollama'">
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >Ollama Base URL</label
                    >
                    <input
                      type="text"
                      v-model="ollamaBaseUrl"
                      placeholder="http://localhost:11434"
                      class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm"
                    />
                    <p class="text-xs theme-text-muted mt-1.5">
                      Free & local.
                      <a
                        href="https://ollama.ai"
                        target="_blank"
                        class="theme-info hover:underline"
                        >Download Ollama</a
                      >
                      to get started.
                    </p>
                  </div>

                  <!-- Claude Code Status -->
                  <div v-else-if="aiProvider === 'claude-code'">
                    <label class="block text-sm font-medium theme-text-secondary mb-2"
                      >Claude Code CLI Status</label
                    >
                    <div class="flex items-center gap-2 mb-2">
                      <div
                        v-if="isCheckingClaudeCode"
                        class="flex items-center gap-2 text-sm theme-text-muted"
                      >
                        <Loader2 class="w-4 h-4 animate-spin" />
                        Checking...
                      </div>
                      <div
                        v-else-if="
                          claudeCodeStatus?.installed && claudeCodeStatus?.authenticated
                        "
                        class="flex items-center gap-2 text-sm theme-ok"
                      >
                        <Check class="w-4 h-4" />
                        Connected
                      </div>
                      <div
                        v-else-if="
                          claudeCodeStatus?.installed && !claudeCodeStatus?.authenticated
                        "
                        class="flex items-center gap-2 text-sm theme-warn"
                      >
                        <AlertCircle class="w-4 h-4" />
                        Not authenticated
                      </div>
                      <div
                        v-else-if="claudeCodeStatus"
                        class="flex items-center gap-2 text-sm theme-err"
                      >
                        <X class="w-4 h-4" />
                        Not installed
                      </div>
                    </div>
                    <p class="text-xs theme-text-muted mt-1.5">
                      Uses your Claude Pro/Max subscription. Run
                      <span class="font-mono">claude</span> in your terminal to authenticate.
                    </p>
                  </div>

                  <!-- Model selection -->
                  <div>
                    <div class="flex items-center justify-between mb-2">
                      <label class="text-sm font-medium theme-text-secondary">Model</label>
                      <button
                        @click="fetchModels(undefined, true)"
                        :disabled="isLoadingModels || !hasApiKey"
                        class="flex items-center gap-1 text-xs theme-text-muted hover:theme-text-primary transition-colors disabled:opacity-50"
                        :title="hasApiKey ? 'Refresh models' : 'Enter an API key to fetch models'"
                      >
                        <RefreshCw class="w-3 h-3" :class="{ 'animate-spin': isLoadingModels }" />
                        Refresh
                      </button>
                    </div>
                    <!-- Loading state -->
                    <div
                      v-if="isLoadingModels"
                      class="flex items-center gap-2 px-3 py-2 rounded-lg theme-bg-secondary text-sm theme-text-muted"
                    >
                      <Loader2 class="w-4 h-4 animate-spin" />
                      Loading models...
                    </div>
                    <!-- Error state -->
                    <div
                      v-else-if="modelFetchError"
                      class="px-3 py-2 rounded-lg theme-err-soft border theme-err-line text-sm theme-err"
                    >
                      {{ modelFetchError }}
                    </div>
                    <!-- Model dropdown -->
                    <template v-else>
                      <select
                        v-model="aiModel"
                        :disabled="availableModels.length === 0"
                        class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm disabled:opacity-50"
                      >
                        <option v-for="model in availableModels" :key="model.id" :value="model.id">
                          {{ model.displayName || model.id }}
                        </option>
                      </select>
                      <!-- Status text below dropdown -->
                      <div
                        v-if="!hasApiKey && aiProvider !== 'ollama'"
                        class="flex items-center gap-1.5 text-xs theme-text-muted mt-1.5"
                      >
                        <AlertCircle class="w-3 h-3 flex-shrink-0" />
                        Enter your API key above to load the latest models
                      </div>
                      <div
                        v-else-if="modelsFetchedFromApi && providerModels.length > 0"
                        class="flex items-center gap-1.5 text-xs theme-ok mt-1.5"
                      >
                        <Check class="w-3 h-3 flex-shrink-0" />
                        {{ providerModels.length }} model{{
                          providerModels.length === 1 ? '' : 's'
                        }}
                        loaded from {{ aiProvider === 'ollama' ? 'Ollama' : 'API' }}
                      </div>
                    </template>
                  </div>

                  <!-- Test connection -->
                  <div class="flex items-center gap-3">
                    <button
                      @click="testConnection"
                      :disabled="isTestingConnection"
                      class="flex items-center gap-2 px-3 py-2 text-sm rounded-lg theme-bg-secondary theme-text-primary border theme-border hover:theme-bg-tertiary transition-colors disabled:opacity-50"
                    >
                      <Loader2 v-if="isTestingConnection" class="w-4 h-4 animate-spin" />
                      <Sparkles v-else class="w-4 h-4" />
                      {{ isTestingConnection ? 'Testing...' : 'Test Connection' }}
                    </button>
                    <div v-if="connectionTestResult" class="flex items-center gap-1.5 text-sm">
                      <Check v-if="connectionTestResult.success" class="w-4 h-4 theme-ok" />
                      <X v-else class="w-4 h-4 theme-err" />
                      <span
                        :class="connectionTestResult.success ? 'theme-ok' : 'theme-err'"
                      >
                        {{
                          connectionTestResult.success ? 'Connected!' : connectionTestResult.error
                        }}
                      </span>
                    </div>
                  </div>
                </div>

                <p v-else class="text-xs theme-text-muted text-center mb-4">
                  You can enable and configure AI later in Settings.
                </p>

                <div class="flex gap-3">
                  <button @click="prevStep" class="btn btn-secondary flex-1">Back</button>
                  <button @click="nextStep" class="btn btn-primary flex-1">Continue</button>
                </div>
              </div>

              <!-- Step 4: External Editor -->
              <div v-else-if="currentStep === 4" key="step4">
                <div class="text-center mb-6">
                  <div
                    class="w-12 h-12 mx-auto mb-4 rounded-xl theme-accent-bg flex items-center justify-center"
                  >
                    <svg
                      class="w-6 h-6 theme-accent-text"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4"
                      />
                    </svg>
                  </div>
                  <h2 class="text-xl font-bold theme-text-primary mb-2">External Editor</h2>
                  <p class="theme-text-secondary text-sm">
                    Choose your preferred code editor for opening files
                  </p>
                </div>

                <!-- Editor selection grid -->
                <div class="grid grid-cols-2 gap-2 mb-4">
                  <button
                    v-for="editor in EXTERNAL_EDITOR_OPTIONS.filter((e) => e.value !== 'custom')"
                    :key="editor.value"
                    @click="selectedEditor = editor.value"
                    class="flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all text-left"
                    :class="
                      selectedEditor === editor.value
                        ? 'theme-accent-bg theme-accent-text'
                        : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                    "
                  >
                    <span class="flex-1">{{ editor.label }}</span>
                    <Check v-if="selectedEditor === editor.value" class="w-4 h-4" />
                  </button>
                </div>

                <!-- Custom option -->
                <button
                  @click="selectedEditor = 'custom'"
                  class="w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-all text-left mb-4"
                  :class="
                    selectedEditor === 'custom'
                      ? 'theme-accent-bg theme-accent-text'
                      : 'theme-bg-secondary theme-text-primary hover:theme-bg-tertiary'
                  "
                >
                  <span class="flex-1">Custom Command</span>
                  <Check v-if="selectedEditor === 'custom'" class="w-4 h-4" />
                </button>

                <!-- Custom command input -->
                <div v-if="selectedEditor === 'custom'" class="mb-4">
                  <label class="block text-sm font-medium theme-text-secondary mb-2"
                    >Custom Editor Command</label
                  >
                  <input
                    type="text"
                    v-model="customEditorCommand"
                    placeholder="e.g., nvim, vim, emacs"
                    class="w-full px-3 py-2 rounded-lg theme-bg-secondary theme-text-primary border theme-edge focus:theme-edge-focus focus:outline-none text-sm"
                  />
                  <p class="text-xs theme-text-muted mt-1.5">
                    Enter the CLI command for your editor (must be in PATH)
                  </p>
                </div>

                <p class="text-xs theme-text-muted text-center mb-4">
                  Right-click files in the sidebar to open them in your editor
                </p>

                <div class="flex gap-3">
                  <button @click="prevStep" class="btn btn-secondary flex-1">Back</button>
                  <button @click="nextStep" class="btn btn-primary flex-1">Continue</button>
                </div>
              </div>

              <!-- Step 5: Ready -->
              <div v-else-if="currentStep === 5" key="step5" class="text-center">
                <div class="mb-6">
                  <div
                    class="w-16 h-16 mx-auto mb-4 rounded-full theme-ok-soft flex items-center justify-center"
                  >
                    <Check class="w-8 h-8 theme-ok" />
                  </div>
                  <h2 class="text-2xl font-bold theme-text-primary mb-2">You're all set!</h2>
                  <p class="theme-text-secondary">
                    Start by adding a Laravel project from the sidebar
                  </p>
                </div>

                <div class="space-y-3 mb-8 text-left">
                  <div class="flex items-center gap-3 p-3 rounded-lg theme-bg-secondary">
                    <div class="w-8 h-8 rounded-lg theme-info-soft flex items-center justify-center">
                      <span class="theme-info font-bold text-sm">1</span>
                    </div>
                    <div class="text-sm theme-text-primary">Add a Laravel project</div>
                  </div>
                  <div class="flex items-center gap-3 p-3 rounded-lg theme-bg-secondary">
                    <div class="w-8 h-8 rounded-lg theme-info-soft flex items-center justify-center">
                      <span class="theme-info font-bold text-sm">2</span>
                    </div>
                    <div class="text-sm theme-text-primary">Write PHP code in the editor</div>
                  </div>
                  <div class="flex items-center gap-3 p-3 rounded-lg theme-bg-secondary">
                    <div class="w-8 h-8 rounded-lg theme-info-soft flex items-center justify-center">
                      <span class="theme-info font-bold text-sm">3</span>
                    </div>
                    <div class="text-sm theme-text-primary">
                      Press
                      <kbd class="px-1.5 py-0.5 rounded theme-bg-tertiary text-xs">Cmd+Enter</kbd>
                      to run
                    </div>
                  </div>
                </div>

                <button @click="completeOnboarding" class="btn btn-primary w-full">
                  Get Started
                </button>
              </div>
            </Transition>
          </div>
  </BaseModal>
</template>

<style scoped>
/* Step transition */
.step-enter-active,
.step-leave-active {
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;
}

.step-enter-from {
  opacity: 0;
  transform: translateX(20px);
}

.step-leave-to {
  opacity: 0;
  transform: translateX(-20px);
}
</style>

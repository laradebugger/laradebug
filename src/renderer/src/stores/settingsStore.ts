import { defineStore } from 'pinia'
import { ref, computed, toRaw } from 'vue'
import type { AppSettings, AISettings } from '@shared/types'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'

const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  provider: 'openai',
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'gpt-4o',
  autocomplete: {
    enabled: false,
    triggerDelay: 300,
    contextLines: 50,
    model: '',
    maxTokens: 128
  },
  basePrompt: '',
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

export const DEFAULT_SETTINGS: AppSettings = {
  rayAutoStart: true,
  rayPort: 23517,
  debuggerGracePeriod: 5000,
  defaultTimeout: 30000,
  resultMode: 'auto',
  valueCapture: DEFAULT_VALUE_CAPTURE,
  hideEmptyCaptures: true,
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'system',
  externalEditor: 'vscode',
  externalEditorCustomCommand: '',
  ai: DEFAULT_AI_SETTINGS,
  featureFlags: {
    databaseConnectionSwitcher: false
  },
  onboardingComplete: false
}

export type PreferencesPage =
  | 'general'
  | 'editor'
  | 'assistant'
  | 'capture'
  | 'environment'
  | 'remotes'
  | 'database'
/** The ids older callers pass; they open the page that holds those settings now */
const OLD_TABS = { debugger: 'capture', ai: 'assistant', docker: 'environment' } as const
export type SettingsTab = PreferencesPage | keyof typeof OLD_TABS

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<AppSettings>({ ...DEFAULT_SETTINGS })
  const showModal = ref(false)
  const isLoading = ref(false)
  const page = ref<PreferencesPage>('general') // the page shown, kept between openings

  // Computed
  const rayAutoStart = computed(() => settings.value.rayAutoStart)
  const rayPort = computed(() => settings.value.rayPort)
  const defaultTimeout = computed(() => settings.value.defaultTimeout)
  const resultMode = computed(() => settings.value.resultMode ?? 'auto')
  const editorFontSize = computed(() => settings.value.editorFontSize)
  const editorFontFamily = computed(() => settings.value.editorFontFamily)
  const editorLineHeight = computed(() => settings.value.editorLineHeight)
  const theme = computed(() => settings.value.theme)
  // What paints: the setting, or for System what macOS says right now (followed live)
  const systemDark = ref(true)
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    systemDark.value = mq.matches
    mq.addEventListener?.('change', () => (systemDark.value = mq.matches))
  }
  const resolvedTheme = computed<'dark' | 'light'>(() =>
    settings.value.theme === 'system'
      ? systemDark.value
        ? 'dark'
        : 'light'
      : settings.value.theme === 'light'
        ? 'light'
        : 'dark'
  )

  // Load settings from main process
  async function loadSettings(): Promise<void> {
    isLoading.value = true
    try {
      settings.value = await window.electronAPI.getSettings()
    } catch (error) {
      console.error('Failed to load settings:', error)
    } finally {
      isLoading.value = false
    }
  }

  // Update a single setting
  async function updateSetting<K extends keyof AppSettings>(
    key: K,
    value: AppSettings[K]
  ): Promise<void> {
    try {
      // Ensure value is a plain value for IPC serialization
      const plainValue = typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value
      await window.electronAPI.setSetting(key, plainValue)
      settings.value[key] = plainValue
    } catch (error) {
      console.error(`Failed to update setting ${key}:`, error)
      throw error
    }
  }

  // Update multiple settings at once
  async function updateSettings(updates: Partial<AppSettings>): Promise<void> {
    try {
      // Convert reactive proxy to plain object for IPC serialization
      const plainUpdates = JSON.parse(JSON.stringify(toRaw(updates)))
      await window.electronAPI.updateSettings(plainUpdates)
      settings.value = { ...settings.value, ...plainUpdates }
    } catch (error) {
      console.error('Failed to update settings:', error)
      throw error
    }
  }

  // Reset all settings to defaults
  async function resetSettings(): Promise<void> {
    try {
      await window.electronAPI.resetSettings()
      settings.value = { ...DEFAULT_SETTINGS }
    } catch (error) {
      console.error('Failed to reset settings:', error)
      throw error
    }
  }

  function openModal(tab?: SettingsTab): void {
    if (tab) page.value = (OLD_TABS[tab as keyof typeof OLD_TABS] ?? tab) as PreferencesPage
    showModal.value = true
  }

  function closeModal(): void {
    showModal.value = false
  }

  return {
    settings,
    showModal,
    isLoading,
    page,
    rayAutoStart,
    rayPort,
    defaultTimeout,
    resultMode,
    editorFontSize,
    editorFontFamily,
    editorLineHeight,
    theme,
    resolvedTheme,
    loadSettings,
    updateSetting,
    updateSettings,
    resetSettings,
    openModal,
    closeModal
  }
})

import Store from 'electron-store'
import { logger } from './LoggerService'
import { secureStorageService } from './SecureStorageService'
import type {
  AppSettings,
  AISettings,
  AIAutocompleteSettings,
  ClaudeCodePermissions,
  FeatureFlags
} from '../../shared/types'
import { DEFAULT_VALUE_CAPTURE, clampValueCapture } from '../../shared/types'

// API key field names and their secure storage keys
const API_KEY_MAPPINGS: Array<{
  field: 'openaiApiKey' | 'anthropicApiKey' | 'googleApiKey'
  secureKey: string
  name: string
}> = [
  { field: 'openaiApiKey', secureKey: 'ai.openaiApiKey', name: 'OpenAI' },
  { field: 'anthropicApiKey', secureKey: 'ai.anthropicApiKey', name: 'Anthropic' },
  { field: 'googleApiKey', secureKey: 'ai.googleApiKey', name: 'Google' }
]

const API_KEY_FIELDS = new Set<string>(API_KEY_MAPPINGS.map((m) => m.field))

function redactForLog(key: string, value: unknown): unknown {
  if (API_KEY_FIELDS.has(key)) return '<redacted>'
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactForLog(k, v)
    }
    return out
  }
  return value
}

// Re-export for backwards compatibility
export type { AppSettings } from '../../shared/types'

/**
 * Default AI autocomplete settings
 */
const DEFAULT_AUTOCOMPLETE_SETTINGS: AIAutocompleteSettings = {
  enabled: false,
  triggerDelay: 300,
  contextLines: 50,
  model: '', // Empty = use provider default fast model
  maxTokens: 128
}

/**
 * Default base prompt for Laravel context
 */
const DEFAULT_BASE_PROMPT = `## Environment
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

/**
 * Default Claude Code TCC permissions state
 */
const DEFAULT_CLAUDE_CODE_PERMISSIONS: ClaudeCodePermissions = {
  modalShown: false,
  status: {
    documents: 'not_requested',
    downloads: 'not_requested',
    desktop: 'not_requested',
    pictures: 'not_requested'
  }
}

/**
 * Default AI settings
 */
const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  provider: 'openai',
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'gpt-4o',
  autocomplete: DEFAULT_AUTOCOMPLETE_SETTINGS,
  basePrompt: DEFAULT_BASE_PROMPT,
  claudeCodePermissions: DEFAULT_CLAUDE_CODE_PERMISSIONS
}

const DEFAULT_FEATURE_FLAGS: FeatureFlags = {
  databaseConnectionSwitcher: false
}

/**
 * Default settings values
 */
const DEFAULT_SETTINGS: AppSettings = {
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
  featureFlags: DEFAULT_FEATURE_FLAGS,
  onboardingComplete: false
}

interface SettingsStore {
  settings: AppSettings
}

/**
 * Settings service for managing application preferences
 * Uses electron-store for persistent storage
 */
export class SettingsService {
  private store: Store<SettingsStore>

  constructor() {
    this.store = new Store<SettingsStore>({
      name: 'settings',
      defaults: {
        settings: DEFAULT_SETTINGS
      }
    })
    this.moveStoredKeysToSecureStorage()
  }

  /**
   * Write settings to disk without the API keys, which live in secure storage
   */
  private persist(settings: AppSettings): void {
    const ai = { ...settings.ai }
    for (const { field } of API_KEY_MAPPINGS) {
      delete ai[field]
    }
    this.store.set('settings', { ...settings, ai })
  }

  /**
   * Earlier versions could write API keys into settings.json. Move any that
   * are still there into secure storage and rewrite the file without them.
   */
  private moveStoredKeysToSecureStorage(): void {
    const stored = this.store.get('settings', DEFAULT_SETTINGS)
    const found = API_KEY_MAPPINGS.filter(({ field }) => stored.ai?.[field])
    if (found.length === 0) return

    for (const { field, secureKey } of found) {
      const plainValue = stored.ai[field]
      if (plainValue && !secureStorageService.getSecureValue(secureKey)) {
        secureStorageService.setSecureValue(secureKey, plainValue)
      }
    }
    this.persist(stored)
    logger.info(`Moved ${found.length} API key(s) from settings.json to secure storage`)
  }

  /**
   * Get all settings (deep merged with defaults for new fields)
   * API keys are retrieved from secure storage
   */
  getAll(): AppSettings {
    const stored = this.store.get('settings', DEFAULT_SETTINGS)

    // Deep merge to ensure new default fields are available
    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...stored,
      ai: {
        ...DEFAULT_AI_SETTINGS,
        ...stored.ai,
        autocomplete: {
          ...DEFAULT_AUTOCOMPLETE_SETTINGS,
          ...(stored.ai?.autocomplete || {})
        },
        claudeCodePermissions: {
          ...DEFAULT_CLAUDE_CODE_PERMISSIONS,
          ...(stored.ai?.claudeCodePermissions || {}),
          status: {
            ...DEFAULT_CLAUDE_CODE_PERMISSIONS.status,
            ...(stored.ai?.claudeCodePermissions?.status || {})
          }
        }
      },
      featureFlags: {
        ...DEFAULT_FEATURE_FLAGS,
        ...(stored.featureFlags || {})
      },
      valueCapture: clampValueCapture(stored.valueCapture)
    }

    // Retrieve API keys from secure storage
    for (const { field, secureKey } of API_KEY_MAPPINGS) {
      const secureValue = secureStorageService.getSecureValue(secureKey)
      if (secureValue) {
        settings.ai[field] = secureValue
      }
    }

    return settings
  }

  /**
   * Get a specific setting value
   */
  get<K extends keyof AppSettings>(key: K): AppSettings[K] {
    const settings = this.getAll()
    return settings[key]
  }

  /**
   * Set a specific setting value
   */
  set<K extends keyof AppSettings>(key: K, value: AppSettings[K]): void {
    this.update({ [key]: value } as Partial<AppSettings>)
  }

  /**
   * Update multiple settings at once
   * API keys are stored in secure storage, not in the regular store
   */
  update(updates: Partial<AppSettings>): void {
    const settings = this.getAll()
    const newSettings = { ...settings, ...updates }
    if (updates.valueCapture) {
      newSettings.valueCapture = clampValueCapture(updates.valueCapture)
    }

    // API keys go to secure storage; persist() leaves them out of the file
    if (updates.ai) {
      for (const { field, secureKey } of API_KEY_MAPPINGS) {
        if (field in updates.ai) {
          const value = updates.ai[field]
          if (value) {
            secureStorageService.setSecureValue(secureKey, value)
          } else {
            secureStorageService.deleteSecureValue(secureKey)
          }
        }
      }
    }

    this.persist(newSettings)
    logger.debug('Settings updated:', redactForLog('', updates))
  }

  /**
   * Reset all settings to defaults
   * Also clears API keys from secure storage
   */
  reset(): void {
    this.store.set('settings', DEFAULT_SETTINGS)

    // Clear all API keys from secure storage
    for (const { secureKey } of API_KEY_MAPPINGS) {
      secureStorageService.deleteSecureValue(secureKey)
    }

    logger.info('Settings reset to defaults (including secure storage)')
  }

  /**
   * Reset a specific setting to its default
   */
  resetKey<K extends keyof AppSettings>(key: K): void {
    this.set(key, DEFAULT_SETTINGS[key])
  }
}

// Export singleton instance
export const settingsService = new SettingsService()

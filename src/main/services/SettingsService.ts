import Store from 'electron-store'
import { logger } from './LoggerService'
import type { AppSettings, AISettings, AIAutocompleteSettings } from '../../shared/types'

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
 * Default AI settings
 */
const DEFAULT_AI_SETTINGS: AISettings = {
  enabled: false,
  provider: 'openai',
  ollamaBaseUrl: 'http://localhost:11434',
  model: 'gpt-4o',
  autocomplete: DEFAULT_AUTOCOMPLETE_SETTINGS,
  basePrompt: DEFAULT_BASE_PROMPT
}

/**
 * Default settings values
 */
const DEFAULT_SETTINGS: AppSettings = {
  rayAutoStart: true,
  rayPort: 23517,
  debuggerGracePeriod: 5000,
  defaultTimeout: 30000,
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'dark',
  ai: DEFAULT_AI_SETTINGS,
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

    logger.debug('SettingsService initialized with settings:', this.getAll())
  }

  /**
   * Get all settings (deep merged with defaults for new fields)
   */
  getAll(): AppSettings {
    const stored = this.store.get('settings', DEFAULT_SETTINGS)
    // Deep merge to ensure new default fields are available
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      ai: {
        ...DEFAULT_AI_SETTINGS,
        ...stored.ai,
        autocomplete: {
          ...DEFAULT_AUTOCOMPLETE_SETTINGS,
          ...(stored.ai?.autocomplete || {})
        }
      }
    }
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
    const settings = this.getAll()
    settings[key] = value
    this.store.set('settings', settings)
    logger.debug(`Setting updated: ${key} = ${value}`)
  }

  /**
   * Update multiple settings at once
   */
  update(updates: Partial<AppSettings>): void {
    const settings = this.getAll()
    const newSettings = { ...settings, ...updates }
    this.store.set('settings', newSettings)
    logger.debug('Settings updated:', updates)
  }

  /**
   * Reset all settings to defaults
   */
  reset(): void {
    this.store.set('settings', DEFAULT_SETTINGS)
    logger.info('Settings reset to defaults')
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

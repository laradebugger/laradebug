import Store from 'electron-store'
import { logger } from './LoggerService'

/**
 * Application settings interface
 */
export interface AppSettings {
  // Debugger server settings
  rayAutoStart: boolean
  rayPort: number

  // Execution settings
  defaultTimeout: number // in milliseconds

  // UI settings
  editorFontSize: number
  editorFontFamily: string
  editorLineHeight: number
  theme: 'dark' | 'light'
}

/**
 * Default settings values
 */
const DEFAULT_SETTINGS: AppSettings = {
  rayAutoStart: true,
  rayPort: 23517,
  defaultTimeout: 30000,
  editorFontSize: 12,
  editorFontFamily: 'Menlo',
  editorLineHeight: 22,
  theme: 'dark'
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
   * Get all settings
   */
  getAll(): AppSettings {
    return this.store.get('settings', DEFAULT_SETTINGS)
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

import Store from 'electron-store'
import { logger } from './LoggerService'

interface SecureStoreSchema {
  keys: Record<string, string>
}

/**
 * Service for storing API keys and other settings
 * Uses plain electron-store (no OS keychain integration)
 */
export class SecureStorageService {
  private store: Store<SecureStoreSchema>

  constructor() {
    this.store = new Store<SecureStoreSchema>({
      name: 'secure-storage',
      defaults: {
        keys: {}
      }
    })
    logger.debug('Storage service initialized')
  }

  /**
   * Check if encryption is available (kept for API compatibility)
   */
  isEncryptionAvailable(): boolean {
    return false
  }

  /**
   * Store a value
   */
  setSecureValue(key: string, value: string): void {
    if (!value) {
      this.deleteSecureValue(key)
      return
    }

    const keys = this.store.get('keys', {})
    keys[key] = value
    this.store.set('keys', keys)
    logger.debug(`Stored value for key: ${key}`)
  }

  /**
   * Retrieve a stored value
   */
  getSecureValue(key: string): string | null {
    const keys = this.store.get('keys', {})
    const storedValue = keys[key]

    if (!storedValue) {
      return null
    }

    // Handle legacy encrypted values (from previous versions)
    if (storedValue.startsWith('plain:')) {
      return storedValue.substring(6)
    }

    return storedValue
  }

  /**
   * Delete a stored value
   */
  deleteSecureValue(key: string): void {
    const keys = this.store.get('keys', {})
    delete keys[key]
    this.store.set('keys', keys)
    logger.debug(`Deleted value for key: ${key}`)
  }

  /**
   * Check if a key exists in storage
   */
  hasSecureValue(key: string): boolean {
    const keys = this.store.get('keys', {})
    return key in keys
  }

  /**
   * Get all stored key names (not values)
   */
  getStoredKeys(): string[] {
    const keys = this.store.get('keys', {})
    return Object.keys(keys)
  }

  /**
   * Clear all storage
   */
  clearAll(): void {
    this.store.set('keys', {})
    logger.debug('Cleared all storage')
  }
}

// Export singleton instance
export const secureStorageService = new SecureStorageService()

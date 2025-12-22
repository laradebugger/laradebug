import { safeStorage } from 'electron'
import Store from 'electron-store'
import { logger } from './LoggerService'

interface SecureStoreSchema {
  encryptedKeys: Record<string, string>
}

/**
 * Service for securely storing sensitive data like API keys
 * Uses Electron's safeStorage API for OS-level encryption
 */
export class SecureStorageService {
  private store: Store<SecureStoreSchema>
  private encryptionAvailable: boolean

  constructor() {
    this.store = new Store<SecureStoreSchema>({
      name: 'secure-storage',
      defaults: {
        encryptedKeys: {}
      }
    })

    // Check if encryption is available (may not be on some Linux systems without a keyring)
    this.encryptionAvailable = safeStorage.isEncryptionAvailable()

    if (!this.encryptionAvailable) {
      logger.warn(
        'Secure storage encryption is not available on this system. API keys will be stored in plaintext.'
      )
    } else {
      logger.debug('Secure storage initialized with encryption')
    }
  }

  /**
   * Check if encryption is available on this system
   */
  isEncryptionAvailable(): boolean {
    return this.encryptionAvailable
  }

  /**
   * Store a value securely (encrypted if available)
   */
  setSecureValue(key: string, value: string): void {
    if (!value) {
      // Remove the key if value is empty
      this.deleteSecureValue(key)
      return
    }

    const encryptedKeys = this.store.get('encryptedKeys', {})

    if (this.encryptionAvailable) {
      try {
        const encrypted = safeStorage.encryptString(value)
        encryptedKeys[key] = encrypted.toString('base64')
        logger.debug(`Stored encrypted value for key: ${key}`)
      } catch (error) {
        logger.error(`Failed to encrypt value for key ${key}:`, error)
        // Fall back to plaintext storage
        encryptedKeys[key] = `plain:${value}`
      }
    } else {
      // Store with prefix to indicate it's not encrypted
      encryptedKeys[key] = `plain:${value}`
    }

    this.store.set('encryptedKeys', encryptedKeys)
  }

  /**
   * Retrieve a securely stored value
   */
  getSecureValue(key: string): string | null {
    const encryptedKeys = this.store.get('encryptedKeys', {})
    const storedValue = encryptedKeys[key]

    if (!storedValue) {
      return null
    }

    // Check if it's a plaintext value (prefixed with 'plain:')
    if (storedValue.startsWith('plain:')) {
      return storedValue.substring(6)
    }

    // It's encrypted, try to decrypt
    if (this.encryptionAvailable) {
      try {
        const buffer = Buffer.from(storedValue, 'base64')
        return safeStorage.decryptString(buffer)
      } catch (error) {
        logger.error(`Failed to decrypt value for key ${key}:`, error)
        return null
      }
    }

    // Encryption not available but value appears encrypted - can't read it
    logger.warn(`Cannot decrypt value for key ${key}: encryption not available`)
    return null
  }

  /**
   * Delete a securely stored value
   */
  deleteSecureValue(key: string): void {
    const encryptedKeys = this.store.get('encryptedKeys', {})
    delete encryptedKeys[key]
    this.store.set('encryptedKeys', encryptedKeys)
    logger.debug(`Deleted secure value for key: ${key}`)
  }

  /**
   * Check if a key exists in secure storage
   */
  hasSecureValue(key: string): boolean {
    const encryptedKeys = this.store.get('encryptedKeys', {})
    return key in encryptedKeys
  }

  /**
   * Get all stored key names (not values)
   */
  getStoredKeys(): string[] {
    const encryptedKeys = this.store.get('encryptedKeys', {})
    return Object.keys(encryptedKeys)
  }

  /**
   * Clear all secure storage
   */
  clearAll(): void {
    this.store.set('encryptedKeys', {})
    logger.debug('Cleared all secure storage')
  }
}

// Export singleton instance
export const secureStorageService = new SecureStorageService()

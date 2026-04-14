import Store from 'electron-store'
import { app } from 'electron'
import { scryptSync, randomBytes, createCipheriv, createDecipheriv } from 'crypto'
import * as os from 'os'
import { logger } from './LoggerService'

interface SecureStoreSchema {
  keys: Record<string, string>
}

// Version tag — bump (enc2:, enc3:, …) if the scheme ever changes, then branch in decrypt()
const ENC_PREFIX = 'enc1:'

// App-specific pepper mixed into key derivation. Not a secret — just another hop
// for casual attackers. Do NOT change this after release or existing data becomes
// undecryptable.
const APP_PEPPER = 'laradebug.v1.secure-storage'

function deriveKey(): Buffer {
  const material = [
    os.hostname(),
    os.userInfo().username,
    app.getPath('userData'),
    APP_PEPPER
  ].join('|')
  const salt = Buffer.from(APP_PEPPER)
  return scryptSync(material, salt, 32)
}

function encryptValue(plaintext: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${ENC_PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${ciphertext.toString('base64')}`
}

function decryptValue(payload: string, key: Buffer): string | null {
  if (!payload.startsWith(ENC_PREFIX)) return null
  const [ivB64, tagB64, ctB64] = payload.slice(ENC_PREFIX.length).split(':')
  if (!ivB64 || !tagB64 || !ctB64) return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'))
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'))
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(ctB64, 'base64')),
      decipher.final()
    ])
    return plaintext.toString('utf8')
  } catch {
    return null
  }
}

/**
 * Storage for API keys and other secrets.
 *
 * Values are encrypted with AES-256-GCM using a key derived from stable
 * machine identifiers (hostname + username + userData path + app pepper)
 * via scrypt. No OS keychain is touched, so there are no macOS Keychain
 * prompts. This is obfuscation + tamper-evidence against casual leak vectors
 * (accidental commit, cloud sync, backup scrapers, log dumps, copying the
 * file to another machine) — not defense against a local attacker who can
 * execute code as the user.
 */
export class SecureStorageService {
  private store: Store<SecureStoreSchema>
  private _key: Buffer | null = null

  constructor() {
    this.store = new Store<SecureStoreSchema>({
      name: 'secure-storage',
      defaults: {
        keys: {}
      }
    })
    logger.debug('Storage service initialized')
  }

  private get key(): Buffer {
    if (!this._key) {
      this._key = deriveKey()
    }
    return this._key
  }

  /**
   * Encryption is always available — we use Node's built-in crypto.
   */
  isEncryptionAvailable(): boolean {
    return true
  }

  /**
   * Store a value (encrypted).
   */
  setSecureValue(key: string, value: string): void {
    if (!value) {
      this.deleteSecureValue(key)
      return
    }

    const encrypted = encryptValue(value, this.key)
    const keys = this.store.get('keys', {})
    keys[key] = encrypted
    this.store.set('keys', keys)
    logger.debug(`Stored value for key: ${key}`)
  }

  /**
   * Retrieve and decrypt a stored value. Returns null if the value is missing
   * or decryption fails (e.g. machine identifiers changed).
   */
  getSecureValue(key: string): string | null {
    const keys = this.store.get('keys', {})
    const storedValue = keys[key]
    if (!storedValue) return null

    const decrypted = decryptValue(storedValue, this.key)
    if (decrypted === null) {
      logger.warn(`Failed to decrypt value for key: ${key} (machine changed or corrupted data)`)
    }
    return decrypted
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

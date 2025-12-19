import { vi } from 'vitest'

/**
 * Mock for Electron's safeStorage module
 */
export function createMockSafeStorage(): {
  safeStorage: typeof import('electron').safeStorage
  setEncryptionAvailable: (available: boolean) => void
  getStoredValues: () => Map<string, string>
  clear: () => void
} {
  let encryptionAvailable = true
  const storedValues = new Map<string, string>()

  const mockSafeStorage = {
    isEncryptionAvailable: vi.fn(() => encryptionAvailable),
    encryptString: vi.fn((plainText: string): Buffer => {
      // Simple mock encryption: just base64 encode with a prefix
      const encoded = Buffer.from(`encrypted:${plainText}`).toString('base64')
      return Buffer.from(encoded)
    }),
    decryptString: vi.fn((encrypted: Buffer): string => {
      // Decode and remove prefix
      const decoded = encrypted.toString()
      const decodedStr = Buffer.from(decoded, 'base64').toString()
      if (decodedStr.startsWith('encrypted:')) {
        return decodedStr.substring(10)
      }
      throw new Error('Invalid encrypted data')
    })
  }

  return {
    safeStorage: mockSafeStorage as unknown as typeof import('electron').safeStorage,
    setEncryptionAvailable: (available: boolean) => {
      encryptionAvailable = available
    },
    getStoredValues: () => storedValues,
    clear: () => storedValues.clear()
  }
}

/**
 * Mock for electron-store
 */
export function createMockStore<T extends Record<string, unknown>>(
  defaults: T = {} as T
): {
  Store: new (options?: { name?: string; defaults?: { settings: T } }) => {
    get<K extends keyof T>(key: K, defaultValue?: T[K]): T[K]
    set<K extends keyof T>(key: K, value: T[K]): void
    has(key: keyof T): boolean
    delete(key: keyof T): void
    clear(): void
    store: T
  }
  getStoreData: () => T
  setStoreData: (data: T) => void
  clear: () => void
} {
  let storeData: T = { ...defaults }

  class MockStoreInstance {
    private data: T

    constructor(options?: { name?: string; defaults?: { settings: T } }) {
      this.data = options?.defaults?.settings
        ? { ...options.defaults.settings }
        : { ...storeData }
    }

    get<K extends keyof T>(key: K, defaultValue?: T[K]): T[K] {
      const keys = String(key).split('.')
      let value: unknown = this.data

      for (const k of keys) {
        if (value && typeof value === 'object' && k in value) {
          value = (value as Record<string, unknown>)[k]
        } else {
          return defaultValue as T[K]
        }
      }

      return (value ?? defaultValue) as T[K]
    }

    set<K extends keyof T>(key: K, value: T[K]): void {
      const keys = String(key).split('.')
      if (keys.length === 1) {
        this.data[key] = value
      } else {
        let obj: Record<string, unknown> = this.data as Record<string, unknown>
        for (let i = 0; i < keys.length - 1; i++) {
          if (!(keys[i] in obj)) {
            obj[keys[i]] = {}
          }
          obj = obj[keys[i]] as Record<string, unknown>
        }
        obj[keys[keys.length - 1]] = value
      }
      storeData = { ...this.data }
    }

    has(key: keyof T): boolean {
      return key in this.data
    }

    delete(key: keyof T): void {
      delete this.data[key]
      storeData = { ...this.data }
    }

    clear(): void {
      this.data = {} as T
      storeData = {} as T
    }

    get store(): T {
      return this.data
    }
  }

  return {
    Store: MockStoreInstance,
    getStoreData: () => storeData,
    setStoreData: (data: T) => {
      storeData = data
    },
    clear: () => {
      storeData = {} as T
    }
  }
}

/**
 * Mock for Electron's app module
 */
export function createMockApp(): typeof import('electron').app {
  return {
    getName: vi.fn(() => 'laravel-tinker-app'),
    getVersion: vi.fn(() => '1.0.0'),
    getPath: vi.fn((name: string) => `/mock/path/${name}`),
    isReady: vi.fn(() => true),
    whenReady: vi.fn(() => Promise.resolve()),
    quit: vi.fn(),
    on: vi.fn(),
    once: vi.fn(),
    off: vi.fn(),
    emit: vi.fn()
  } as unknown as typeof import('electron').app
}

/**
 * Mock for Electron's dialog module
 */
export function createMockDialog(): typeof import('electron').dialog {
  return {
    showOpenDialog: vi.fn(() =>
      Promise.resolve({ canceled: false, filePaths: ['/mock/selected/path'] })
    ),
    showSaveDialog: vi.fn(() =>
      Promise.resolve({ canceled: false, filePath: '/mock/save/path' })
    ),
    showMessageBox: vi.fn(() => Promise.resolve({ response: 0, checkboxChecked: false })),
    showErrorBox: vi.fn()
  } as unknown as typeof import('electron').dialog
}

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { seedStore, readStoreFile, resetStores } from './mocks/mockElectronStore'
import { SettingsService } from '../SettingsService'

vi.mock('electron-store', async () => ({
  default: (await import('./mocks/mockElectronStore')).MockElectronStore
}))

const secureValues = vi.hoisted(() => new Map<string, string>())

vi.mock('../SecureStorageService', () => ({
  secureStorageService: {
    getSecureValue: (key: string) => secureValues.get(key) ?? null,
    setSecureValue: (key: string, value: string) => {
      secureValues.set(key, value)
    },
    deleteSecureValue: (key: string) => {
      secureValues.delete(key)
    }
  }
}))

const SECRET = 'sk-ant-test-secret-value'

describe('SettingsService API key storage', () => {
  beforeEach(() => {
    resetStores()
    secureValues.clear()
  })

  it('keeps a stored API key out of settings.json when an unrelated setting is updated', () => {
    secureValues.set('ai.anthropicApiKey', SECRET)
    const service = new SettingsService()

    service.update({ onboardingComplete: true })

    expect(readStoreFile('settings')).not.toContain(SECRET)
    expect(service.getAll().onboardingComplete).toBe(true)
    expect(service.getAll().ai.anthropicApiKey).toBe(SECRET)
  })

  it('keeps a stored API key out of settings.json when a single setting is set', () => {
    secureValues.set('ai.anthropicApiKey', SECRET)
    const service = new SettingsService()

    service.set('rayAutoStart', false)

    expect(readStoreFile('settings')).not.toContain(SECRET)
    expect(service.getAll().rayAutoStart).toBe(false)
  })

  it('stores a key passed through set("ai") in secure storage only', () => {
    const service = new SettingsService()

    service.set('ai', { ...service.getAll().ai, openaiApiKey: SECRET })

    expect(readStoreFile('settings')).not.toContain(SECRET)
    expect(secureValues.get('ai.openaiApiKey')).toBe(SECRET)
  })

  it('moves a key that was already written to settings.json into secure storage', () => {
    const defaults = new SettingsService().getAll()
    seedStore('settings', {
      settings: { ...defaults, ai: { ...defaults.ai, googleApiKey: SECRET } }
    })

    const service = new SettingsService()

    expect(readStoreFile('settings')).not.toContain(SECRET)
    expect(secureValues.get('ai.googleApiKey')).toBe(SECRET)
    expect(service.getAll().ai.googleApiKey).toBe(SECRET)
  })

  it('does not replace a secure key with an older plain-text copy', () => {
    const defaults = new SettingsService().getAll()
    secureValues.set('ai.googleApiKey', 'current-key')
    seedStore('settings', {
      settings: { ...defaults, ai: { ...defaults.ai, googleApiKey: 'stale-plain-key' } }
    })

    const service = new SettingsService()

    expect(readStoreFile('settings')).not.toContain('stale-plain-key')
    expect(service.getAll().ai.googleApiKey).toBe('current-key')
  })

  it('defaults and clamps the value capture limits', () => {
    const service = new SettingsService()
    expect(service.getAll().valueCapture).toEqual({ maxItems: 200, maxString: 10000, maxDepth: 8 })

    service.update({ valueCapture: { maxItems: 99999, maxString: 10, maxDepth: 0 } })

    expect(service.getAll().valueCapture).toEqual({ maxItems: 5000, maxString: 1000, maxDepth: 2 })
  })
})

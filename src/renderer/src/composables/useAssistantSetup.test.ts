import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useAssistantSetup } from './useAssistantSetup'
import { useSettingsStore } from '../stores/settingsStore'

const api = {
  aiCheckClaudeCodeStatus: vi.fn(async () => ({ installed: true, authenticated: false })),
  aiGetModels: vi.fn(async () => ({ available: true, models: [{ id: 'gpt-5' }] })),
  aiTestConnection: vi.fn(async () => ({ success: true })),
  aiOpenClaudeLogin: vi.fn(async () => ({ opened: true }))
}

describe('useAssistantSetup', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(api).forEach((f) => f.mockClear())
    window.electronAPI = api as never
    const s = useSettingsStore()
    s.settings.ai = {
      ...s.settings.ai,
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      anthropicApiKey: 'k'
    }
    vi.spyOn(s, 'updateSetting').mockImplementation(async (k, v) => {
      ;(s.settings as Record<string, unknown>)[k] = v
    })
  })

  it("a provider switch saves it and lists that provider's models", async () => {
    const a = useAssistantSetup()
    useSettingsStore().settings.ai.openaiApiKey = 'sk'
    await a.pickProvider('openai')
    expect(a.ai.value.provider).toBe('openai')
    expect(api.aiGetModels).toHaveBeenCalledWith('openai', false)
    expect(a.modelList.value.map((m) => m.id)).toEqual(['gpt-5'])
  })
  it('falls back to the static list when the live list fails, and says why', async () => {
    api.aiGetModels.mockRejectedValueOnce(new Error('offline'))
    const a = useAssistantSetup()
    await a.fetchModels(true)
    expect(a.modelError.value).toBe('offline')
    expect(a.modelList.value.length).toBeGreaterThan(0)
  })
  it('Claude Code not signed in says so', async () => {
    const a = useAssistantSetup()
    await a.checkClaude()
    expect(a.status('claude-code')).toBe('not logged in')
  })
  it('the test reports how long it took', async () => {
    const a = useAssistantSetup()
    await a.testConnection()
    expect(a.test.value?.success).toBe(true)
    expect(typeof a.test.value?.ms).toBe('number')
  })

  it('a switch to a provider without a key yet picks one of its models, never leaves the old one', async () => {
    const a = useAssistantSetup()
    useSettingsStore().settings.ai.openaiApiKey = undefined
    useSettingsStore().settings.ai.model = 'sonnet'
    await a.pickProvider('openai')
    expect(a.modelList.value.map((m) => m.id)).toContain(a.ai.value.model)
  })

  it("a provider switch drops the old provider's live list before the new one arrives", async () => {
    const a = useAssistantSetup()
    await a.fetchModels()
    expect(a.models.value.length).toBeGreaterThan(0)
    api.aiGetModels.mockImplementationOnce(() => new Promise(() => {}) as never)
    void a.pickProvider('claude-code')
    await Promise.resolve()
    await Promise.resolve()
    expect(a.models.value).toEqual([])
  })
})

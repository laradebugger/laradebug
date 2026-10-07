import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import AssistantPage from './AssistantPage.vue'
import { useSettingsStore } from '../../../stores/settingsStore'
import { DEFAULT_BASE_PROMPT } from '../../../assistant/defaultPrompt'

const api = {
  aiGetModels: vi.fn(async () => ({
    available: true,
    models: [{ id: 'claude-sonnet-4-5' }, { id: 'claude-haiku-4-5' }]
  })),
  aiCheckClaudeCodeStatus: vi.fn(async () => ({ installed: true, authenticated: true })),
  aiTestConnection: vi.fn(async () => ({ success: true })),
  aiOpenClaudeLogin: vi.fn(async () => ({ opened: true, command: 'claude auth login' }))
}
let updateSetting: ReturnType<typeof vi.spyOn>
let updateSettings: ReturnType<typeof vi.spyOn>

describe('AssistantPage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    Object.values(api).forEach((f) => f.mockClear())
    window.electronAPI = new Proxy(api, {
      get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {})
    }) as never
    const s = useSettingsStore()
    s.settings.ai = {
      ...s.settings.ai,
      enabled: true,
      provider: 'anthropic',
      model: 'claude-sonnet-4-5',
      anthropicApiKey: 'sk-ant-abc9f2'
    }
    updateSetting = vi.spyOn(s, 'updateSetting').mockImplementation(async (k, v) => {
      ;(s.settings as Record<string, unknown>)[k] = v
    })
    updateSettings = vi.spyOn(s, 'updateSettings').mockResolvedValue()
  })
  const lastAi = () => updateSetting.mock.calls.filter((c) => c[0] === 'ai').at(-1)?.[1]

  it('shows a card per provider with its status, and switching saves the provider', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    const cards = w.findAll('[data-test^="provider-"]')
    expect(cards.map((c) => c.attributes('data-test'))).toEqual([
      'provider-claude-code',
      'provider-anthropic',
      'provider-openai',
      'provider-google',
      'provider-ollama'
    ])
    expect(w.get('[data-test="provider-anthropic"]').text()).toContain('key set · …9f2')
    expect(w.get('[data-test="provider-openai"]').text()).toContain('no key')
    expect(w.get('[data-test="provider-anthropic"]').attributes('aria-pressed')).toBe('true')
    await w.get('[data-test="provider-claude-code"]').trigger('click')
    await flushPromises()
    expect(lastAi()).toMatchObject({ provider: 'claude-code' })
  })

  it('saves an API key on blur only, and the model on change', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    const key = w.get('input[aria-label="Anthropic API key"]')
    await key.trigger('focus')
    await key.setValue('sk-ant-new')
    expect(updateSetting).not.toHaveBeenCalledWith(
      'ai',
      expect.objectContaining({ anthropicApiKey: 'sk-ant-new' })
    )
    await key.trigger('blur')
    expect(lastAi()).toMatchObject({ anthropicApiKey: 'sk-ant-new' })
    await w.get('select[aria-label="Model"]').setValue('claude-haiku-4-5')
    expect(lastAi()).toMatchObject({ model: 'claude-haiku-4-5' })
  })

  it('saves completion settings on release, and resets the context prompt', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    await w.get('[aria-label="Complete as I type"]').trigger('click')
    expect(lastAi()?.autocomplete).toMatchObject({ enabled: true })
    const delay = w.get('input[aria-label="Trigger delay"]')
    await delay.setValue('500')
    await delay.trigger('change')
    expect(lastAi()?.autocomplete).toMatchObject({ triggerDelay: 500 })
    await w.get('[data-test="prompt-reset"]').trigger('click')
    expect(lastAi()).toMatchObject({ basePrompt: DEFAULT_BASE_PROMPT })
  })

  it('resets the page but keeps the API keys and the permissions state', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    await (w.vm as unknown as { reset: () => Promise<void> }).reset()
    const ai = updateSettings.mock.calls.at(-1)?.[0]?.ai
    expect(ai).toMatchObject({
      enabled: false,
      provider: 'openai',
      anthropicApiKey: 'sk-ant-abc9f2'
    })
    expect(ai.basePrompt).toBe(DEFAULT_BASE_PROMPT)
  })

  it('tests the connection and shows the result under its row', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    await w.get('[data-test="test-connection"]').trigger('click')
    await flushPromises()
    expect(api.aiTestConnection).toHaveBeenCalled()
    expect(w.get('[data-test="test-result"]').text()).toContain('Connected')
  })

  it('a prompt still being edited is saved when the dialog closes under it', async () => {
    const w = mount(AssistantPage)
    await flushPromises()
    await w.get('textarea[aria-label="Laravel context prompt"]').setValue('Use Pest.')
    w.unmount()
    await flushPromises()
    expect(lastAi()).toMatchObject({ basePrompt: 'Use Pest.' })
  })

  it('an emptied context prompt stays empty: it shows empty and is not saved back as the default', async () => {
    const s = useSettingsStore()
    s.settings.ai = { ...s.settings.ai, basePrompt: '' }
    const w = mount(AssistantPage)
    await flushPromises()
    const area = w.get('textarea[aria-label="Laravel context prompt"]')
    expect((area.element as HTMLTextAreaElement).value).toBe('')
    w.unmount()
    await flushPromises()
    expect(lastAi()).toBeUndefined()
  })
})

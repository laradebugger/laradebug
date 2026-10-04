import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ModelPicker from './ModelPicker.vue'
import { useSettingsStore } from '../../stores/settingsStore'

describe('ModelPicker', () => {
  const api = { aiGetModels: vi.fn(), updateSettings: vi.fn(async () => ({})) }
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.aiGetModels.mockReset()
    api.updateSettings.mockClear()
    window.electronAPI = api as never
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'claude-code',
      model: 'claude-opus-4',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: {} as never
    }
  })

  it('shows the configured model while the list loads, then the list with it ticked', async () => {
    let resolve!: (v: unknown) => void
    api.aiGetModels.mockReturnValue(new Promise((r) => (resolve = r)))
    const w = mount(ModelPicker, { attachTo: '#app' })
    expect(w.get('[data-test="model-trigger"]').text()).toContain('claude-opus-4')
    await w.get('[data-test="model-trigger"]').trigger('click')
    resolve({
      available: true,
      models: [
        { id: 'claude-opus-4', displayName: 'Opus 4' },
        { id: 'claude-sonnet-4-5', displayName: 'Sonnet 4.5' }
      ]
    })
    await flushPromises()
    expect(
      document
        .querySelector('#overlays [data-test="model-claude-opus-4"]')
        ?.getAttribute('aria-checked')
    ).toBe('true')
    document
      .querySelector<HTMLButtonElement>('#overlays [data-test="model-claude-sonnet-4-5"]')!
      .click()
    await flushPromises()
    expect(api.updateSettings).toHaveBeenCalledWith(
      expect.objectContaining({ ai: expect.objectContaining({ model: 'claude-sonnet-4-5' }) })
    )
  })

  it('lists a configured model that is not in the list first, and shows a failure line', async () => {
    api.aiGetModels.mockResolvedValue({
      available: false,
      models: [],
      error: 'Claude Code CLI is not installed'
    })
    const w = mount(ModelPicker, { attachTo: '#app' })
    await w.get('[data-test="model-trigger"]').trigger('click')
    await flushPromises()
    expect(
      document.querySelector('#overlays [data-test="model-claude-opus-4"]')?.textContent
    ).toContain('configured')
    expect(document.querySelector('#overlays [data-test="model-error"]')?.textContent).toContain(
      'not installed'
    )
  })

  it('shows the display name of the configured model as soon as the list is in, without opening', async () => {
    api.aiGetModels.mockResolvedValue({
      available: true,
      models: [{ id: 'claude-opus-4', displayName: 'Opus 4' }]
    })
    const w = mount(ModelPicker, { attachTo: '#app' })
    await flushPromises()
    expect(w.get('[data-test="model-trigger"]').text()).toContain('Opus 4')
    expect(w.get('[data-test="model-trigger"]').text()).not.toContain('claude-opus-4')
  })
})

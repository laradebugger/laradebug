import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import OnboardingWizard from './OnboardingWizard.vue'
import { useSettingsStore } from '../../stores/settingsStore'

let updateSettings: ReturnType<typeof vi.spyOn>
let updateSetting: ReturnType<typeof vi.spyOn>
function setup() {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  window.electronAPI = new Proxy(
    {
      aiCheckClaudeCodeStatus: vi.fn(async () => ({ installed: true, authenticated: true })),
      aiGetModels: vi.fn(async () => ({ available: true, models: [{ id: 'sonnet' }] }))
    },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => Promise.resolve()) }
  ) as never
  window.matchMedia = vi.fn(() => ({
    matches: true,
    addEventListener: () => {},
    removeEventListener: () => {}
  })) as never
  const s = useSettingsStore()
  updateSetting = vi.spyOn(s, 'updateSetting').mockImplementation(async (k, v) => {
    ;(s.settings as Record<string, unknown>)[k] = v
  })
  updateSettings = vi.spyOn(s, 'updateSettings').mockImplementation(async (u) => {
    Object.assign(s.settings, u)
  })
  return mount(OnboardingWizard, { props: { show: true }, attachTo: '#app' })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const primary = () => q('[data-test="wizard-next"]')!
const pillState = (i: number) => all('[data-test="step-pill"]')[i].dataset.state

describe('OnboardingWizard', () => {
  beforeEach(() => vi.clearAllMocks())

  it('starts on Before you run: the mark, the welcome, three numbered lines, no Back', async () => {
    const w = setup()
    await flushPromises()
    // "of 2" until Tasks 4 and 5 add their steps; those tasks' tests check "of 4"
    expect(q('[data-test="wizard-count"]')?.textContent).toMatch(/^1 of /)
    expect(q('[data-test="wizard-mark"]')).not.toBeNull()
    expect(document.body.textContent).toContain('Welcome to Laradebug')
    expect(all('[data-test="safety-line"]').map((l) => l.textContent?.trim().slice(0, 1))).toEqual([
      '1',
      '2',
      '3'
    ])
    expect(q('[data-test="wizard-back"]')).toBeNull()
    expect(pillState(0)).toBe('current')
    expect(pillState(1)).toBe('ahead')
    w.unmount()
  })

  it('opens with Continue focused, not a step pill', async () => {
    const w = setup()
    await flushPromises()
    await new Promise((r) => setTimeout(r, 0))
    expect(document.activeElement?.getAttribute('data-test')).toBe('wizard-next')
    w.unmount()
  })

  it('walks forward and back; a done step is green and can be clicked; steps ahead cannot', async () => {
    const w = setup()
    await flushPromises()
    all('[data-test="step-pill"]')[1].click()
    await flushPromises()
    expect(q('[data-test="wizard-count"]')?.textContent).toMatch(/^1 of /)
    primary().click()
    await flushPromises()
    expect(q('[data-test="wizard-count"]')?.textContent).toMatch(/^2 of /)
    expect(pillState(0)).toBe('done')
    all('[data-test="step-pill"]')[0].click()
    await flushPromises()
    expect(q('[data-test="wizard-count"]')?.textContent).toMatch(/^1 of /)
    expect(q('[data-test="wizard-back"]')).toBeNull()
    w.unmount()
  })

  it('⌘↵ continues', async () => {
    const w = setup()
    await flushPromises()
    q('[role="dialog"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
    )
    await flushPromises()
    expect(q('[data-test="wizard-count"]')?.textContent).toMatch(/^2 of /)
    w.unmount()
  })

  it('the theme applies and saves on click; System is chosen for a new install', async () => {
    const w = setup()
    await flushPromises()
    primary().click()
    await flushPromises()
    const cards = all('[data-test="theme-card"]')
    expect(cards.map((c) => c.dataset.value)).toEqual(['system', 'dark', 'light'])
    expect(cards[0].getAttribute('aria-pressed')).toBe('true')
    cards[2].click()
    await flushPromises()
    expect(updateSetting).toHaveBeenCalledWith('theme', 'light')
    w.unmount()
  })

  it('the System card previews both themes; Dark and Light one each', async () => {
    const w = setup()
    await flushPromises()
    primary().click()
    await flushPromises()
    const layers = all('[data-test="theme-card"]').map(
      (c) => c.querySelectorAll('[data-test="theme-preview"]').length
    )
    expect(layers).toEqual([2, 1, 1])
    w.unmount()
  })

  it('Skip setup marks it done and closes, keeping what was chosen', async () => {
    const w = setup()
    await flushPromises()
    primary().click()
    await flushPromises()
    all('[data-test="theme-card"]')[2].click()
    await flushPromises()
    q('[data-test="wizard-skip"]')!.click()
    await flushPromises()
    expect(updateSettings).toHaveBeenCalledWith({ onboardingComplete: true })
    expect(useSettingsStore().settings.theme).toBe('light')
    expect(w.emitted('complete')).toBeTruthy()
    w.unmount()
  })

  it('only Finish or Skip close it: no ✕, and the backdrop and ⎋ leave it open', async () => {
    const w = setup()
    await flushPromises()
    expect(q('[aria-label="Close"]')).toBeNull()
    q('[data-test="backdrop"]')!.click()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await flushPromises()
    expect(updateSettings).not.toHaveBeenCalled()
    expect(w.emitted('complete')).toBeFalsy()
    expect(q('[data-test="wizard-count"]')).not.toBeNull()
    w.unmount()
  })
})

describe('OnboardingWizard: the assistant', () => {
  async function toAssistant() {
    const w = setup()
    await flushPromises()
    primary().click()
    await flushPromises()
    primary().click()
    await flushPromises()
    return w
  }

  it('lists the providers with Off; choosing one saves it and enables the assistant; Off disables it', async () => {
    const w = await toAssistant()
    expect(all('[data-test="provider-card"]').map((c) => c.dataset.value)).toEqual([
      'claude-code',
      'anthropic',
      'openai',
      'google',
      'ollama',
      'off'
    ])
    all('[data-test="provider-card"]')[1].click()
    await flushPromises()
    expect(useSettingsStore().settings.ai.provider).toBe('anthropic')
    expect(useSettingsStore().settings.ai.enabled).toBe(true)
    all('[data-test="provider-card"]')[5].click()
    await flushPromises()
    expect(useSettingsStore().settings.ai.enabled).toBe(false)
    w.unmount()
  })

  it('an API-key provider shows the key, the model and the test, with its result inline', async () => {
    const w = await toAssistant()
    window.electronAPI.aiTestConnection = vi.fn(async () => ({
      success: false,
      error: 'invalid x-api-key'
    })) as never
    all('[data-test="provider-card"]')[1].click()
    await flushPromises()
    expect(q('[data-test="assistant-key"]')).not.toBeNull()
    expect(q('[data-test="assistant-model"]')).not.toBeNull()
    q('[data-test="assistant-test"]')!.click()
    await flushPromises()
    expect(q('[data-test="assistant-test-result"]')?.textContent).toMatch(/key/i)
    // a failed test never blocks going on
    expect(primary().hasAttribute('disabled')).toBe(false)
    w.unmount()
  })

  it('opening the step with Claude Code already chosen lists its live models', async () => {
    const w = setup()
    const s = useSettingsStore()
    s.settings.ai = { ...s.settings.ai, provider: 'claude-code', model: 'sonnet', enabled: true }
    await flushPromises()
    primary().click()
    await flushPromises()
    primary().click()
    await flushPromises()
    expect(window.electronAPI.aiGetModels).toHaveBeenCalledWith('claude-code', false)
    const sel = q('[data-test="assistant-model"]') as HTMLSelectElement
    expect([...sel.options].map((o) => o.value)).toEqual(['sonnet'])
    w.unmount()
  })

  it('while the live list loads the select says so, never the built-in list', async () => {
    let answer: (v: unknown) => void = () => {}
    const w = setup()
    window.electronAPI.aiGetModels = vi.fn(() => new Promise((r) => (answer = r))) as never
    const s = useSettingsStore()
    s.settings.ai = { ...s.settings.ai, provider: 'claude-code', model: 'sonnet', enabled: true }
    await flushPromises()
    primary().click()
    await flushPromises()
    primary().click()
    await flushPromises()
    const sel = () => q('[data-test="assistant-model"]') as HTMLSelectElement
    expect([...sel().options].map((o) => o.text.trim())).toEqual(['Loading models…'])
    expect(sel().disabled).toBe(true)
    answer({ available: true, models: [{ id: 'opus', displayName: 'Opus 5.5' }] })
    await flushPromises()
    expect([...sel().options].map((o) => o.text.trim())).toEqual(['sonnet', 'Opus 5.5'])
    w.unmount()
  })

  it("with no key yet the select asks for one; a saved key lists the provider's live models", async () => {
    const w = setup()
    const s = useSettingsStore()
    s.settings.ai = {
      ...s.settings.ai,
      provider: 'anthropic',
      model: 'x',
      anthropicApiKey: undefined,
      enabled: true
    }
    await flushPromises()
    primary().click()
    await flushPromises()
    primary().click()
    await flushPromises()
    const sel = () => q('[data-test="assistant-model"]') as HTMLSelectElement
    expect([...sel().options].map((o) => o.text.trim())).toEqual(['Add a key to list models'])
    expect(sel().disabled).toBe(true)
    window.electronAPI.aiGetModels = vi.fn(async () => ({
      available: true,
      models: [{ id: 'claude-opus-5-5', displayName: 'Claude Opus 5.5' }]
    })) as never
    const key = q('[data-test="assistant-key"]') as HTMLInputElement
    key.value = 'sk-ant-1'
    key.dispatchEvent(new Event('input'))
    key.dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(window.electronAPI.aiGetModels).toHaveBeenCalledWith('anthropic', true)
    expect(sel().disabled).toBe(false)
    expect([...sel().options].map((o) => o.text.trim())).toEqual(['Claude Opus 5.5'])
    expect(s.settings.ai.model).toBe('claude-opus-5-5')
    w.unmount()
  })

  it('the model select shows a saved model the list does not have, never a blank', async () => {
    const w = setup()
    const s = useSettingsStore()
    s.settings.ai = {
      ...s.settings.ai,
      provider: 'anthropic',
      model: 'old-model',
      anthropicApiKey: 'k',
      enabled: true
    }
    await flushPromises()
    primary().click()
    await flushPromises()
    primary().click()
    await flushPromises()
    const sel = q('[data-test="assistant-model"]') as HTMLSelectElement
    expect(sel.value).toBe('old-model')
    w.unmount()
  })

  it('Claude Code: signed in, not signed in (Sign in), not installed (how to install)', async () => {
    for (const [status, text] of [
      [{ installed: true, authenticated: true }, 'Signed in'],
      [{ installed: true, authenticated: false }, 'Sign in'],
      [{ installed: false, authenticated: false }, 'npm install -g @anthropic-ai/claude-code']
    ] as const) {
      const w = setup()
      window.electronAPI.aiCheckClaudeCodeStatus = vi.fn(async () => status) as never
      await flushPromises()
      primary().click()
      await flushPromises()
      primary().click()
      await flushPromises()
      all('[data-test="provider-card"]')[0].click()
      await flushPromises()
      expect(document.body.textContent).toContain(text)
      w.unmount()
    }
  })

  it('skipping after choosing a provider keeps it', async () => {
    const w = await toAssistant()
    all('[data-test="provider-card"]')[2].click()
    await flushPromises()
    q('[data-test="wizard-skip"]')!.click()
    await flushPromises()
    expect(useSettingsStore().settings.ai.provider).toBe('openai')
    expect(updateSettings).toHaveBeenCalledWith({ onboardingComplete: true })
    w.unmount()
  })
  it('a key still being typed is saved when ⌘↵ continues', async () => {
    const w = await toAssistant()
    all('[data-test="provider-card"]')[1].click()
    await flushPromises()
    const input = q('[data-test="assistant-key"]') as HTMLInputElement
    input.focus()
    input.value = 'sk-ant-typed'
    input.dispatchEvent(new Event('input'))
    q('[role="dialog"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
    )
    await flushPromises()
    expect(useSettingsStore().settings.ai.anthropicApiKey).toBe('sk-ant-typed')
    w.unmount()
  })
})

describe('OnboardingWizard: the editor', () => {
  async function toEditor() {
    const w = setup()
    await flushPromises()
    for (let i = 0; i < 3; i++) {
      primary().click()
      await flushPromises()
    }
    return w
  }
  it('cards for the editors (no Atom); a click saves it', async () => {
    const w = await toEditor()
    const cards = all('[data-test="editor-card"]')
    expect(cards.map((c) => c.dataset.value)).toEqual([
      'vscode',
      'cursor',
      'phpstorm',
      'zed',
      'sublime'
    ])
    cards[2].click()
    await flushPromises()
    expect(useSettingsStore().settings.externalEditor).toBe('phpstorm')
    w.unmount()
  })
  it('your own command or app path chooses Custom and saves on blur', async () => {
    const w = await toEditor()
    const f = q('[data-test="editor-custom"]') as HTMLInputElement
    f.value = '/Applications/Nova.app'
    f.dispatchEvent(new Event('input'))
    f.dispatchEvent(new Event('blur'))
    await flushPromises()
    expect(useSettingsStore().settings.externalEditor).toBe('custom')
    expect(useSettingsStore().settings.externalEditorCustomCommand).toBe('/Applications/Nova.app')
    w.unmount()
  })
  it('Finish marks setup done and closes', async () => {
    const w = await toEditor()
    expect(q('[data-test="wizard-count"]')?.textContent).toContain('4 of 4')
    expect(all('[data-test="step-pill"]')).toHaveLength(4)
    expect(primary().textContent).toContain('Finish')
    primary().click()
    await flushPromises()
    expect(updateSettings).toHaveBeenCalledWith({ onboardingComplete: true })
    expect(w.emitted('complete')).toBeTruthy()
    w.unmount()
  })

  it('a custom command still focused is saved when ⌘↵ finishes', async () => {
    const w = await toEditor()
    const input = q('[data-test="editor-custom"]') as HTMLInputElement
    input.focus()
    input.value = '/Applications/Nova.app'
    input.dispatchEvent(new Event('input'))
    q('[role="dialog"]')!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true })
    )
    await flushPromises()
    expect(useSettingsStore().settings.externalEditorCustomCommand).toBe('/Applications/Nova.app')
    w.unmount()
  })
})

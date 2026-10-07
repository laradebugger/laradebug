import { computed, ref } from 'vue'
import { AI_MODEL_OPTIONS, type AIModelInfo, type AIProvider, type AISettings } from '@shared/types'
import { usePrefSave } from '../components/Settings/pages/usePrefSave'
import { modelAfterProviderSwitch } from '../assistant/models'

/**
 * Setting up the assistant: the provider, Claude Code's status and sign-in, the live model list,
 * the key, the connection test. Preferences → Assistant and the onboarding step both use it, so a
 * fix to the behaviour lands in both; each keeps its own markup.
 */
export function useAssistantSetup() {
  const { store, save } = usePrefSave()
  const ai = computed(() => store.settings.ai)
  function saveAi(patch: Partial<AISettings>): Promise<void> {
    return save('ai', { ...ai.value, ...patch })
  }

  // ── Providers ──
  const PROVIDERS: { id: AIProvider; label: string }[] = [
    { id: 'claude-code', label: 'Claude Code' },
    { id: 'anthropic', label: 'Anthropic' },
    { id: 'openai', label: 'OpenAI' },
    { id: 'google', label: 'Google' },
    { id: 'ollama', label: 'Ollama' }
  ]
  const KEYS: Partial<Record<AIProvider, 'anthropicApiKey' | 'openaiApiKey' | 'googleApiKey'>> = {
    anthropic: 'anthropicApiKey',
    openai: 'openaiApiKey',
    google: 'googleApiKey'
  }
  const claude = ref<{ installed: boolean; authenticated: boolean } | null>(null)
  function status(p: AIProvider): string {
    if (p === 'claude-code') {
      if (!claude.value) return 'checking…'
      if (!claude.value.installed) return 'not installed'
      return claude.value.authenticated ? 'logged in' : 'not logged in'
    }
    if (p === 'ollama') return ai.value.ollamaBaseUrl || 'localhost:11434'
    const key = ai.value[KEYS[p]!]
    return key ? `key set · …${key.slice(-3)}` : 'no key'
  }
  const keyName = computed(() => KEYS[ai.value.provider])

  // ── Models ──
  const models = ref<AIModelInfo[]>([])
  const loading = ref(false)
  const modelError = ref<string | null>(null)
  const fallback = (p: AIProvider): AIModelInfo[] =>
    (AI_MODEL_OPTIONS[p] ?? []).map((id) => ({ id }))
  const modelList = computed(() =>
    models.value.length ? models.value : fallback(ai.value.provider)
  )
  const modelGone = computed(
    () => models.value.length > 0 && !models.value.some((m) => m.id === ai.value.model)
  )

  async function checkClaude(): Promise<void> {
    try {
      claude.value = await window.electronAPI.aiCheckClaudeCodeStatus()
    } catch {
      claude.value = { installed: false, authenticated: false }
    }
  }

  /** The provider's models, live where it can list them; `switched`: a model from another provider is replaced */
  async function fetchModels(force = false, switched = false): Promise<void> {
    const p = ai.value.provider
    loading.value = true
    modelError.value = null
    try {
      if (p === 'claude-code') {
        await checkClaude()
        if (!claude.value?.installed) throw new Error('Claude Code CLI is not installed')
        if (!claude.value.authenticated) throw new Error('Claude Code CLI is not logged in')
      }
      if (KEYS[p] && !ai.value[KEYS[p]!]) {
        models.value = []
      } else {
        const result = await window.electronAPI.aiGetModels(p, force)
        models.value = result.available ? result.models : []
        if (result.error) modelError.value = result.error
      }
    } catch (e) {
      models.value = []
      modelError.value = e instanceof Error ? e.message : String(e)
    } finally {
      loading.value = false
    }
    // Against the live list or the fallback: a provider without a key yet still gets one of its own
    const list = modelList.value
    if (switched && list.length && !list.some((m) => m.id === ai.value.model)) {
      await saveAi({ model: modelAfterProviderSwitch(list, ai.value.model) })
    }
  }

  async function pickProvider(p: AIProvider): Promise<void> {
    if (p === ai.value.provider) return
    test.value = null
    models.value = []
    await saveAi({
      provider: p,
      ...(p === 'claude-code' && !ai.value.model ? { model: 'sonnet' } : {})
    })
    await fetchModels(false, true)
  }
  async function saveKey(value: string): Promise<void> {
    if (!keyName.value) return
    await saveAi({ [keyName.value]: value } as Partial<AISettings>)
    await fetchModels(true)
    // A model picked before the key (from the built-in list) gives way to a live one
    const live = models.value
    if (live.length && !live.some((m) => m.id === ai.value.model)) {
      await saveAi({ model: modelAfterProviderSwitch(live, ai.value.model) })
    }
  }
  async function login(): Promise<void> {
    await window.electronAPI.aiOpenClaudeLogin()
  }

  // ── Test connection ──
  const testing = ref(false)
  const test = ref<{ success: boolean; error?: string; ms?: number } | null>(null)
  async function testConnection(): Promise<void> {
    testing.value = true
    test.value = null
    try {
      const started = performance.now()
      const r = await window.electronAPI.aiTestConnection()
      test.value = { ...r, ms: Math.round(performance.now() - started) }
    } catch (e) {
      test.value = { success: false, error: e instanceof Error ? e.message : String(e) }
    } finally {
      testing.value = false
    }
  }

  return {
    ai,
    saveAi,
    PROVIDERS,
    KEYS,
    keyName,
    claude,
    status,
    checkClaude,
    login,
    models,
    modelList,
    loading,
    modelError,
    modelGone,
    fetchModels,
    pickProvider,
    saveKey,
    testing,
    test,
    testConnection
  }
}

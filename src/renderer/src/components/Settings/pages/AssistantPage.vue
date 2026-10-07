<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RefreshCw, Loader2, Check, X, Sparkles } from 'lucide-vue-next'
import {
  AI_MODEL_OPTIONS,
  AI_AUTOCOMPLETE_MODEL_DEFAULTS,
  type AIModelInfo,
  type AIProvider,
  type AISettings
} from '@shared/types'
import PrefRow from '../parts/PrefRow.vue'
import PrefSection from '../parts/PrefSection.vue'
import PrefToggle from '../parts/PrefToggle.vue'
import PrefText from '../parts/PrefText.vue'
import { usePrefSave } from './usePrefSave'
import { DEFAULT_SETTINGS } from '../../../stores/settingsStore'
import { DEFAULT_BASE_PROMPT } from '../../../assistant/defaultPrompt'
import { modelAfterProviderSwitch } from '../../../assistant/models'

// The assistant: which provider and model, inline completions, the project context it is given
const { store, save, saveMany } = usePrefSave()
const ai = computed(() => store.settings.ai)
const auto = computed(() => ai.value.autocomplete)

function saveAi(patch: Partial<AISettings>): Promise<void> {
  return save('ai', { ...ai.value, ...patch })
}
function saveAuto(patch: Partial<AISettings['autocomplete']>): Promise<void> {
  return saveAi({ autocomplete: { ...auto.value, ...patch } })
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
const KEY_PLACEHOLDER: Partial<Record<AIProvider, string>> = {
  anthropic: 'sk-ant-…',
  openai: 'sk-…',
  google: 'AIza…'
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
const fallback = (p: AIProvider): AIModelInfo[] => (AI_MODEL_OPTIONS[p] ?? []).map((id) => ({ id }))
const modelList = computed(() => (models.value.length ? models.value : fallback(ai.value.provider)))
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
    } else if (KEYS[p] && !ai.value[KEYS[p]!]) {
      models.value = []
      return
    }
    const result = await window.electronAPI.aiGetModels(p, force)
    models.value = result.available ? result.models : []
    if (result.error) modelError.value = result.error
    if (switched && models.value.length && !models.value.some((m) => m.id === ai.value.model)) {
      await saveAi({ model: modelAfterProviderSwitch(models.value, ai.value.model) })
    }
  } catch (e) {
    models.value = []
    modelError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

async function pickProvider(p: AIProvider): Promise<void> {
  if (p === ai.value.provider) return
  test.value = null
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
}
async function login(): Promise<void> {
  await window.electronAPI.aiOpenClaudeLogin()
}

// ── Test connection ──
const testing = ref(false)
const test = ref<{ success: boolean; error?: string } | null>(null)
async function testConnection(): Promise<void> {
  testing.value = true
  test.value = null
  try {
    test.value = await window.electronAPI.aiTestConnection()
  } catch (e) {
    test.value = { success: false, error: e instanceof Error ? e.message : String(e) }
  } finally {
    testing.value = false
  }
}

// ── Completions ──
const fastDefault = computed(() =>
  ai.value.provider === 'ollama'
    ? (models.value[0]?.id ?? 'none')
    : (AI_AUTOCOMPLETE_MODEL_DEFAULTS[ai.value.provider] ?? '')
)
const slider = (e: Event) => Number((e.target as HTMLInputElement).value)

// ── Prompt ──
// An emptied prompt is a choice (no project context sent), not a missing one: `??`, not `||`
const prompt = ref(ai.value.basePrompt ?? DEFAULT_BASE_PROMPT)
function savePrompt(): void {
  if (prompt.value !== ai.value.basePrompt) void saveAi({ basePrompt: prompt.value })
}
// ⎋ can close the dialog with the prompt still focused
onBeforeUnmount(savePrompt)
function resetPrompt(): void {
  prompt.value = DEFAULT_BASE_PROMPT
  void saveAi({ basePrompt: DEFAULT_BASE_PROMPT })
}

/** Back to the defaults; the API keys are credentials and the permissions state is the system's: both stay */
async function reset(): Promise<void> {
  const base = DEFAULT_SETTINGS.ai
  await saveMany({
    ai: {
      ...base,
      autocomplete: { ...base.autocomplete },
      basePrompt: DEFAULT_BASE_PROMPT,
      anthropicApiKey: ai.value.anthropicApiKey,
      openaiApiKey: ai.value.openaiApiKey,
      googleApiKey: ai.value.googleApiKey,
      claudeCodePermissions: ai.value.claudeCodePermissions
    }
  })
  prompt.value = DEFAULT_BASE_PROMPT
}
defineExpose({ reset })

onMounted(() => {
  void checkClaude()
  void fetchModels()
})

const select =
  'h-[26px] max-w-56 rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus'
const iconBtn =
  'grid h-6 w-6 place-items-center rounded theme-text-muted hover:theme-text-primary disabled:opacity-40'
</script>

<template>
  <div>
    <PrefRow
      title="Assistant"
      description="The panel beside the code, inline completions and the SQL help"
      pref-key="ai.enabled"
    >
      <PrefToggle
        :model-value="ai.enabled"
        label="Assistant"
        @update:model-value="(v) => saveAi({ enabled: v })"
      />
    </PrefRow>

    <PrefSection title="Provider" />
    <div
      class="flex gap-2 pb-2.5 pt-1.5"
      role="group"
      aria-label="Provider"
      data-pref="ai.provider"
    >
      <button
        v-for="p in PROVIDERS"
        :key="p.id"
        :data-test="`provider-${p.id}`"
        type="button"
        :aria-pressed="ai.provider === p.id ? 'true' : 'false'"
        class="min-w-0 flex-1 rounded-md border px-2.5 py-2 text-left text-xs theme-bg-primary"
        :class="
          ai.provider === p.id
            ? 'border-[var(--accent-color)] theme-text-primary shadow-[inset_0_0_0_1px_var(--accent-color)]'
            : 'theme-border theme-text-secondary hover:theme-text-primary'
        "
        @click="pickProvider(p.id)"
      >
        {{ p.label }}
        <span class="mt-0.5 block truncate text-[10.5px] theme-text-muted">{{ status(p.id) }}</span>
      </button>
    </div>

    <PrefRow
      v-if="keyName"
      :title="`${PROVIDERS.find((p) => p.id === ai.provider)?.label} API key`"
      description="Kept encrypted on this Mac, never in the settings file"
      :pref-key="`ai.${keyName}`"
    >
      <PrefText
        :model-value="ai[keyName] ?? ''"
        :label="`${PROVIDERS.find((p) => p.id === ai.provider)?.label} API key`"
        :placeholder="KEY_PLACEHOLDER[ai.provider]"
        secret
        wide
        @commit="saveKey"
      />
    </PrefRow>
    <PrefRow
      v-if="ai.provider === 'ollama'"
      title="Ollama URL"
      description="Your Ollama server"
      pref-key="ai.ollamaBaseUrl"
    >
      <PrefText
        :model-value="ai.ollamaBaseUrl"
        label="Ollama URL"
        placeholder="http://localhost:11434"
        mono
        wide
        :validate="(v) => (/^https?:\/\/\S+$/.test(v) ? null : 'An http(s) URL')"
        @commit="(v) => saveAi({ ollamaBaseUrl: v }).then(() => fetchModels(true))"
      />
    </PrefRow>
    <PrefRow
      v-if="ai.provider === 'claude-code'"
      title="Claude Code CLI"
      description="Your Claude subscription, through the CLI found in your login shell"
      pref-key="ai.claudeCode"
    >
      <span class="text-[11px]" :class="claude?.authenticated ? 'text-success' : 'text-warning'">{{
        status('claude-code')
      }}</span>
      <button
        v-if="claude?.installed && !claude.authenticated"
        type="button"
        class="h-6 rounded-[5px] border theme-border px-2.5 text-[11px] theme-text-secondary hover:theme-text-primary"
        @click="login"
      >
        Log in
      </button>
      <button type="button" :class="iconBtn" aria-label="Check again" @click="fetchModels(true)">
        <RefreshCw class="h-3 w-3" />
      </button>
    </PrefRow>

    <PrefRow
      title="Model"
      description="Used for the panel; completions pick their own below"
      :error="modelError ?? (modelGone ? 'This model is no longer listed' : null)"
      pref-key="ai.model"
    >
      <select
        aria-label="Model"
        :value="ai.model"
        :class="select"
        @change="(e) => saveAi({ model: (e.target as HTMLSelectElement).value })"
      >
        <option v-if="!modelList.some((m) => m.id === ai.model)" :value="ai.model">
          {{ ai.model }}
        </option>
        <option v-for="m in modelList" :key="m.id" :value="m.id">
          {{ m.displayName ?? m.id }}
        </option>
      </select>
      <button
        type="button"
        :class="iconBtn"
        aria-label="Refresh models"
        :disabled="loading"
        @click="fetchModels(true)"
      >
        <Loader2 v-if="loading" class="h-3 w-3 animate-spin" />
        <RefreshCw v-else class="h-3 w-3" />
      </button>
    </PrefRow>
    <PrefRow
      title="Test connection"
      description="Sends one short request with these settings"
      pref-key="ai.test"
    >
      <button
        data-test="test-connection"
        type="button"
        :disabled="testing || !ai.enabled"
        class="flex h-6 items-center gap-1.5 rounded-[5px] border theme-border px-2.5 text-[11px] theme-text-secondary hover:theme-text-primary disabled:opacity-40"
        @click="testConnection"
      >
        <Loader2 v-if="testing" class="h-3 w-3 animate-spin" /><Sparkles v-else class="h-3 w-3" />
        Test
      </button>
      <template #below>
        <p
          v-if="test"
          data-test="test-result"
          class="m-0 mt-1 flex items-center justify-end gap-1 text-[11px]"
          :class="test.success ? 'text-success' : 'text-error'"
        >
          <Check v-if="test.success" class="h-3 w-3" /><X v-else class="h-3 w-3" />
          {{ test.success ? 'Connected' : test.error }}
        </p>
      </template>
    </PrefRow>

    <PrefSection title="Inline completions" />
    <PrefRow
      title="Complete as I type"
      description="Ghost text in the editor; Tab accepts"
      pref-key="ai.autocomplete.enabled"
    >
      <PrefToggle
        :model-value="auto.enabled"
        label="Complete as I type"
        :disabled="!ai.enabled"
        @update:model-value="(v) => saveAuto({ enabled: v })"
      />
    </PrefRow>
    <PrefRow
      title="Trigger delay"
      description="Pause before a completion is asked for"
      pref-key="ai.autocomplete.triggerDelay"
    >
      <span class="font-mono text-[11px] theme-text-secondary">{{ auto.triggerDelay }} ms</span>
      <input
        type="range"
        aria-label="Trigger delay"
        min="100"
        max="1000"
        step="50"
        :value="auto.triggerDelay"
        :disabled="!auto.enabled"
        class="w-36 accent-[var(--accent-color)]"
        @change="(e) => saveAuto({ triggerDelay: slider(e) })"
      />
    </PrefRow>
    <PrefRow
      title="Context lines"
      description="Lines around the cursor sent with each request"
      pref-key="ai.autocomplete.contextLines"
    >
      <span class="font-mono text-[11px] theme-text-secondary">{{ auto.contextLines }}</span>
      <input
        type="range"
        aria-label="Context lines"
        min="10"
        max="200"
        step="10"
        :value="auto.contextLines"
        :disabled="!auto.enabled"
        class="w-36 accent-[var(--accent-color)]"
        @change="(e) => saveAuto({ contextLines: slider(e) })"
      />
    </PrefRow>
    <PrefRow title="Completion model" pref-key="ai.autocomplete.model">
      <select
        aria-label="Completion model"
        :value="auto.model"
        :class="select"
        :disabled="!auto.enabled"
        @change="(e) => saveAuto({ model: (e.target as HTMLSelectElement).value })"
      >
        <option value="">Default · {{ fastDefault }}</option>
        <option v-for="m in modelList" :key="m.id" :value="m.id">
          {{ m.displayName ?? m.id }}
        </option>
      </select>
    </PrefRow>
    <PrefRow
      title="Max tokens"
      description="Longest completion"
      pref-key="ai.autocomplete.maxTokens"
    >
      <span class="font-mono text-[11px] theme-text-secondary">{{ auto.maxTokens }}</span>
      <input
        type="range"
        aria-label="Max tokens"
        min="64"
        max="512"
        step="32"
        :value="auto.maxTokens"
        :disabled="!auto.enabled"
        class="w-36 accent-[var(--accent-color)]"
        @change="(e) => saveAuto({ maxTokens: slider(e) })"
      />
    </PrefRow>

    <PrefSection title="Project context" />
    <div class="pb-2 pt-1" data-pref="ai.basePrompt">
      <div class="flex items-end gap-3">
        <div class="min-w-0 flex-1">
          <div class="text-[12.5px] theme-text-primary">Laravel context prompt</div>
          <div class="mt-0.5 text-[11px] theme-text-muted">
            Given to every conversation, after the project's CLAUDE.md
          </div>
        </div>
        <button
          data-test="prompt-reset"
          type="button"
          class="h-6 flex-none rounded-[5px] px-2 text-[11px] theme-text-muted hover:theme-text-primary"
          @click="resetPrompt"
        >
          Reset to default
        </button>
      </div>
      <textarea
        v-model="prompt"
        aria-label="Laravel context prompt"
        rows="8"
        spellcheck="false"
        class="mt-1.5 block w-full resize-y rounded-[5px] border theme-edge px-2.5 py-2 font-mono text-[11px] leading-[17px] theme-bg-primary theme-text-secondary focus:theme-edge-focus"
        @blur="savePrompt"
      ></textarea>
    </div>
  </div>
</template>

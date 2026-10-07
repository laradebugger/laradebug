<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { Check, X, Loader2 } from 'lucide-vue-next'
import type { AIProvider } from '@shared/types'
import { useAssistantSetup } from '../../../composables/useAssistantSetup'

// Step 3: who answers. Cards per provider, then the chosen one's key or URL, model and test
const a = useAssistantSetup()
const KEY_LINK: Partial<Record<AIProvider, string>> = {
  anthropic: 'https://console.anthropic.com/settings/keys',
  openai: 'https://platform.openai.com/api-keys',
  google: 'https://aistudio.google.com/apikey'
}
const SUB: Record<AIProvider, string> = {
  'claude-code': 'Your Claude subscription; reads the project',
  anthropic: 'API key',
  openai: 'API key',
  google: 'API key',
  ollama: 'Local models'
}
const chosen = computed<AIProvider | 'off'>(() =>
  a.ai.value.enabled ? a.ai.value.provider : 'off'
)
const cards = computed(() => [
  ...a.PROVIDERS.map((p) => ({
    value: p.id as AIProvider | 'off',
    label: p.label,
    sub: SUB[p.id]
  })),
  { value: 'off' as const, label: 'Off', sub: 'No assistant' }
])
const claudeState = computed(() =>
  !a.claude.value
    ? null
    : !a.claude.value.installed
      ? 'missing'
      : a.claude.value.authenticated
        ? 'in'
        : 'out'
)

async function choose(v: AIProvider | 'off'): Promise<void> {
  if (v === 'off') return a.saveAi({ enabled: false })
  if (!a.ai.value.enabled) await a.saveAi({ enabled: true })
  await a.pickProvider(v)
}
const testText = computed(() => {
  const t = a.test.value
  if (!t) return ''
  return t.success ? `Answered in ${((t.ms ?? 0) / 1000).toFixed(1)} s` : (t.error ?? 'No answer')
})
// The built-in list is the fallback when the live one fails, not a placeholder while it loads
const listLoading = computed(() => a.loading.value && a.models.value.length === 0)
// A keyed provider lists its models once it has a key; until then there is nothing to pick from
const needsKey = computed(() => !!a.keyName.value && !a.ai.value[a.keyName.value])
const placeholder = computed(() =>
  needsKey.value ? 'Add a key to list models' : listLoading.value ? 'Loading models…' : null
)
// As Preferences does: the live list for the provider already chosen, not the static fallback
onMounted(() => {
  void a.checkClaude()
  if (chosen.value !== 'off') void a.fetchModels()
})
</script>

<template>
  <div>
    <h2 class="m-0 text-base font-semibold theme-text-primary">The assistant</h2>
    <p class="mb-4 mt-1 text-xs theme-text-secondary">
      Pick who answers. You can change it later in Preferences → Assistant.
    </p>
    <div class="grid grid-cols-3 gap-2">
      <button
        v-for="c in cards"
        :key="c.value"
        data-test="provider-card"
        :data-value="c.value"
        type="button"
        :aria-pressed="chosen === c.value"
        class="flex flex-col gap-1 rounded-[7px] border p-3 text-left theme-bg-primary"
        :class="chosen === c.value ? 'theme-edge-focus' : 'theme-border hover:theme-edge'"
        @click="choose(c.value)"
      >
        <span class="flex items-center gap-2 text-xs font-medium theme-text-primary">
          {{ c.label }}
          <span
            v-if="c.value === 'claude-code' && claudeState"
            class="ml-auto inline-flex items-center gap-1.5 text-[11px] font-normal"
            :class="claudeState === 'in' ? 'theme-ok' : 'theme-warn'"
          >
            <span
              class="h-1.5 w-1.5 rounded-full"
              :class="claudeState === 'in' ? 'theme-ok-bg' : 'theme-warn-bg'"
            ></span>
            {{
              claudeState === 'in'
                ? 'Signed in'
                : claudeState === 'out'
                  ? 'Not signed in'
                  : 'Not installed'
            }}
          </span>
          <Check v-else-if="chosen === c.value" class="ml-auto h-3.5 w-3.5 theme-accent" />
        </span>
        <span class="text-[11.5px] theme-text-muted">{{ c.sub }}</span>
      </button>
    </div>

    <div
      v-if="chosen !== 'off'"
      class="mt-3.5 grid grid-cols-[96px_1fr] items-center gap-x-3.5 gap-y-2.5 rounded-[7px] border theme-border p-3.5 theme-bg-primary"
    >
      <template v-if="chosen === 'claude-code' && claudeState !== 'in'">
        <span class="text-[10px] font-medium uppercase tracking-[.06em] theme-text-secondary"
          >CLI</span
        >
        <span
          v-if="claudeState === 'out'"
          class="flex items-center gap-2 text-xs theme-text-secondary"
        >
          Sign in once with your Claude account.
          <button
            type="button"
            class="h-7 rounded-[5px] border theme-edge px-3 text-xs theme-text-primary hover:theme-bg-hover"
            @click="a.login().then(() => a.checkClaude())"
          >
            Sign in
          </button>
        </span>
        <span v-else class="text-xs theme-text-secondary">
          Install it, then come back:
          <code class="ml-1 font-mono theme-text-primary"
            >npm install -g @anthropic-ai/claude-code</code
          >
        </span>
      </template>
      <template v-if="a.keyName.value">
        <label
          for="assistant-key"
          class="text-[10px] font-medium uppercase tracking-[.06em] theme-text-secondary"
          >API key</label
        >
        <span class="flex items-center gap-2">
          <input
            id="assistant-key"
            data-test="assistant-key"
            type="password"
            autocomplete="off"
            spellcheck="false"
            :placeholder="a.ai.value[a.keyName.value] ? '•••• saved' : 'Paste your key'"
            class="h-7 flex-1 rounded-[5px] border theme-edge px-2.5 font-mono text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
            @blur="
              (e) =>
                (e.target as HTMLInputElement).value &&
                a.saveKey((e.target as HTMLInputElement).value)
            "
          />
          <a
            v-if="KEY_LINK[chosen as AIProvider]"
            :href="KEY_LINK[chosen as AIProvider]"
            target="_blank"
            class="text-[11.5px] theme-info hover:underline"
            >Get a key</a
          >
        </span>
      </template>
      <template v-if="chosen === 'ollama'">
        <label
          for="assistant-url"
          class="text-[10px] font-medium uppercase tracking-[.06em] theme-text-secondary"
          >URL</label
        >
        <input
          id="assistant-url"
          type="text"
          :value="a.ai.value.ollamaBaseUrl"
          placeholder="http://localhost:11434"
          class="h-7 rounded-[5px] border theme-edge px-2.5 font-mono text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
          @blur="
            (e) =>
              a
                .saveAi({ ollamaBaseUrl: (e.target as HTMLInputElement).value })
                .then(() => a.fetchModels(true))
          "
        />
      </template>
      <template v-if="chosen !== 'claude-code' || claudeState === 'in'">
        <label
          for="assistant-model"
          class="text-[10px] font-medium uppercase tracking-[.06em] theme-text-secondary"
          >Model</label
        >
        <select
          id="assistant-model"
          data-test="assistant-model"
          :value="placeholder ? '' : a.ai.value.model"
          :disabled="!!placeholder"
          class="h-7 rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus disabled:opacity-60"
          @change="(e) => a.saveAi({ model: (e.target as HTMLSelectElement).value })"
        >
          <option v-if="placeholder" value="">{{ placeholder }}</option>
          <template v-else>
            <option
              v-if="!a.modelList.value.some((m) => m.id === a.ai.value.model)"
              :value="a.ai.value.model"
            >
              {{ a.ai.value.model }}
            </option>
            <option v-for="m in a.modelList.value" :key="m.id" :value="m.id">
              {{ m.displayName ?? m.id }}
            </option>
          </template>
        </select>
        <span></span>
        <span class="flex items-center gap-2.5">
          <button
            data-test="assistant-test"
            type="button"
            class="inline-flex h-7 items-center gap-1.5 rounded-[5px] border theme-edge px-3 text-xs theme-text-primary hover:theme-bg-hover"
            :disabled="a.testing.value"
            @click="a.testConnection"
          >
            <Loader2 v-if="a.testing.value" class="h-3 w-3 animate-spin" /> Test connection
          </button>
          <span
            v-if="a.test.value"
            data-test="assistant-test-result"
            class="inline-flex items-center gap-1.5 text-xs"
            :class="a.test.value.success ? 'theme-ok' : 'theme-err'"
          >
            <Check v-if="a.test.value.success" class="h-3.5 w-3.5" /><X
              v-else
              class="h-3.5 w-3.5"
            />
            {{ testText }}
          </span>
          <span v-else-if="a.modelError.value" class="text-xs theme-err">{{
            a.modelError.value
          }}</span>
        </span>
      </template>
    </div>
    <p class="mb-0 mt-3 text-[11.5px] leading-relaxed theme-text-muted">
      Keys are kept in the macOS keychain, never in the settings file. The assistant reads the
      project and runs code only when you approve it.
    </p>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { AlertCircle, Copy, Check } from 'lucide-vue-next'
import type { AIErrorInfo } from '@shared/types'

const props = defineProps<{ error: AIErrorInfo; canRetry: boolean; loginCommand: string | null }>()
const emit = defineEmits<{ retry: []; openSettings: []; login: []; switchModel: [] }>()

const BILLING_URLS: Record<string, string> = {
  anthropic: 'https://console.anthropic.com/settings/billing',
  openai: 'https://platform.openai.com/settings/organization/billing/overview',
  google: 'https://console.cloud.google.com/billing',
  'claude-code': 'https://claude.ai/'
}

const isClaudeCode = computed(() => props.error.provider === 'claude-code')
const billingUrl = computed(() => BILLING_URLS[props.error.provider])
const showSettings = computed(
  () => !isClaudeCode.value && ['auth', 'model', 'billing'].includes(props.error.kind)
)
const showLogin = computed(() => isClaudeCode.value && props.error.kind === 'auth')
const showBilling = computed(() => props.error.kind === 'billing' && !!billingUrl.value)
// A rejected API key will not fix itself; a logged-out CLI might after Log in
// Try again on every kind: a retry costs nothing and the cause may have passed
const showRetry = computed(() => props.canRetry)
// A smaller model usually sits under a different limit
const showSmallerModel = computed(() => ['rate-limit', 'limit'].includes(props.error.kind))

const copied = ref(false)
function copyCommand(): void {
  if (!props.loginCommand) return
  navigator.clipboard.writeText(props.loginCommand)
  copied.value = true
  setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div class="p-3 rounded-lg bg-red-500/10 border border-red-500/30 space-y-2">
    <div class="flex items-start gap-2">
      <AlertCircle class="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
      <p class="text-sm text-red-400">{{ error.message }}</p>
    </div>
    <div v-if="loginCommand" class="flex items-center gap-2 text-xs">
      <span class="theme-text-muted">Run in a terminal:</span>
      <code class="px-1.5 py-0.5 rounded theme-bg-primary font-mono theme-text-primary">{{
        loginCommand
      }}</code>
      <button
        class="p-1 rounded theme-text-muted hover:theme-text-primary"
        title="Copy"
        @click="copyCommand"
      >
        <Check v-if="copied" class="w-3 h-3 text-green-500" />
        <Copy v-else class="w-3 h-3" />
      </button>
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <button
        v-if="showLogin"
        class="px-3 py-1.5 text-xs font-medium rounded theme-accent-bg text-accent-text"
        @click="emit('login')"
      >
        Log in
      </button>
      <button
        v-if="showSettings"
        class="px-3 py-1.5 text-xs font-medium rounded theme-accent-bg text-accent-text"
        @click="emit('openSettings')"
      >
        Open AI settings
      </button>
      <a
        v-if="showBilling"
        :href="billingUrl"
        target="_blank"
        rel="noopener"
        class="px-3 py-1.5 text-xs font-medium rounded theme-bg-tertiary border theme-border theme-text-primary hover:theme-bg-hover"
        >{{ isClaudeCode ? 'Open claude.ai' : 'Open billing' }}</a
      >
      <button
        v-if="showSmallerModel"
        data-test="error-smaller-model"
        class="px-3 py-1.5 text-xs font-medium rounded theme-bg-tertiary border theme-border theme-text-primary hover:theme-bg-hover"
        @click="emit('switchModel')"
      >
        Switch to a smaller model
      </button>
      <button
        v-if="showRetry"
        data-test="error-retry"
        class="px-3 py-1.5 text-xs font-medium rounded theme-bg-tertiary border theme-border theme-text-primary hover:theme-bg-hover"
        @click="emit('retry')"
      >
        Try again
      </button>
    </div>
  </div>
</template>

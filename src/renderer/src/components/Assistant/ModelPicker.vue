<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronDown, RefreshCw } from 'lucide-vue-next'
import type { AIModelInfo, AIProvider } from '@shared/types'
import { useSettingsStore } from '../../stores/settingsStore'
import BaseModal from '../UI/BaseModal.vue'

// The model for the next message: listed live from the provider, never from a built-in table
const settingsStore = useSettingsStore()
const provider = computed<AIProvider>(() => settingsStore.settings.ai.provider)
const configured = computed(() => settingsStore.settings.ai.model)

const open = ref(false)
const loading = ref(false)
const listed = ref<AIModelInfo[]>([])
const listedFor = ref<AIProvider | null>(null)
const error = ref<string | null>(null)

const label = computed(
  () => listed.value.find((m) => m.id === configured.value)?.displayName ?? configured.value
)
// The configured model first when the list does not have it, marked as such
const rows = computed<(AIModelInfo & { unlisted?: boolean })[]>(() => {
  if (!configured.value || listed.value.some((m) => m.id === configured.value)) return listed.value
  return [{ id: configured.value, unlisted: true }, ...listed.value]
})

async function fetch(force = false) {
  loading.value = true
  error.value = null
  try {
    const result = await window.electronAPI.aiGetModels(provider.value, force)
    listed.value = result.models
    listedFor.value = provider.value
    if (!result.available || result.error) error.value = result.error ?? 'No models listed'
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not list models'
  } finally {
    loading.value = false
  }
}

function show() {
  open.value = true
  if (listedFor.value !== provider.value) void fetch()
}
watch(provider, () => {
  listed.value = []
  listedFor.value = null
})

async function choose(id: string) {
  open.value = false
  if (id === configured.value) return
  await settingsStore.updateSettings({ ai: { ...settingsStore.settings.ai, model: id } })
}
defineExpose({ open: show })
</script>

<template>
  <button
    data-test="model-trigger"
    type="button"
    class="flex h-6 max-w-[180px] items-center gap-1 rounded px-1.5 font-mono text-[11px] theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
    title="Model for the next message"
    @click="show"
  >
    <span class="truncate">{{ label || 'model' }}</span>
    <ChevronDown class="h-3 w-3 flex-none" />
  </button>

  <BaseModal :open="open" title="Model" size="sm" anchor="top" @close="open = false">
    <div class="p-1 text-xs">
      <div v-if="loading && rows.length === 0" class="px-2 py-1 theme-text-muted">Loading…</div>
      <button
        v-for="m in rows"
        :key="m.id"
        :data-test="`model-${m.id}`"
        type="button"
        role="menuitemradio"
        :aria-checked="m.id === configured"
        class="flex w-full items-baseline gap-2 rounded px-2 py-1 text-left hover:theme-bg-hover"
        :class="m.id === configured ? 'theme-text-primary' : 'theme-text-secondary'"
        @click="choose(m.id)"
      >
        <span class="w-3 flex-none">{{ m.id === configured ? '✓' : '' }}</span>
        <span class="min-w-0 truncate">{{ m.displayName ?? m.id }}</span>
        <span
          v-if="m.displayName"
          class="min-w-0 truncate font-mono text-[10px] theme-text-muted"
          >{{ m.id }}</span
        >
        <span v-if="m.unlisted" class="ml-auto flex-none text-[10px] theme-text-muted"
          >configured</span
        >
      </button>
      <div
        v-if="error"
        data-test="model-error"
        class="px-2 py-1 text-[11px] text-[var(--warning-color)]"
      >
        {{ error }}
      </div>
      <button
        data-test="model-refresh"
        type="button"
        class="mt-1 flex w-full items-center gap-1 rounded border-t theme-border px-2 py-1 text-left theme-text-muted hover:theme-text-primary disabled:opacity-40"
        :disabled="loading"
        @click="fetch(true)"
      >
        <RefreshCw class="h-3 w-3" :class="{ 'animate-spin': loading }" />
        Refresh
      </button>
    </div>
  </BaseModal>
</template>

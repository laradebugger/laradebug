<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { Check, ChevronDown, RefreshCw } from 'lucide-vue-next'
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
// The trigger shows the display name, so the list is wanted as soon as the picker exists (main caches it)
onMounted(() => void fetch())
watch(provider, () => {
  listed.value = []
  listedFor.value = null
  void fetch()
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
    class="flex h-6 max-w-[180px] items-center gap-1 rounded px-1.5 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
    title="Model for the next message"
    @click="show"
  >
    <span class="truncate">{{ label || 'model' }}</span>
    <ChevronDown class="h-3 w-3 flex-none theme-text-muted" />
  </button>

  <BaseModal
    :open="open"
    title="Model for the next message"
    size="sm"
    anchor="top"
    initial-focus="[aria-checked=true]"
    @close="open = false"
  >
    <div class="p-1.5" role="menu">
      <div v-if="loading && rows.length === 0" class="px-2.5 py-2 text-xs theme-text-muted">
        Loading…
      </div>
      <button
        v-for="m in rows"
        :key="m.id"
        :data-test="`model-${m.id}`"
        type="button"
        role="menuitemradio"
        :aria-checked="m.id === configured"
        class="flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left hover:theme-bg-hover"
        @click="choose(m.id)"
      >
        <Check
          class="h-3.5 w-3.5 flex-none"
          :class="m.id === configured ? 'theme-accent' : 'opacity-0'"
        />
        <span
          class="min-w-0 flex-1 truncate text-xs"
          :class="m.id === configured ? 'theme-text-primary' : 'theme-text-secondary'"
        >
          {{ m.displayName ?? m.id }}
        </span>
        <span
          v-if="m.displayName"
          class="min-w-0 max-w-[45%] truncate font-mono text-[10px] theme-text-muted"
          >{{ m.id }}</span
        >
        <span
          v-if="m.unlisted"
          class="flex-none rounded-full border theme-border px-1.5 text-[10px] theme-text-muted"
          >configured</span
        >
      </button>
      <div
        v-if="error"
        data-test="model-error"
        class="px-2.5 py-2 text-[11px] text-[var(--warning-color)]"
      >
        {{ error }}
      </div>
      <button
        data-test="model-refresh"
        type="button"
        class="mt-1 flex w-full items-center gap-2 border-t theme-border px-2.5 py-2 text-left text-xs theme-text-muted hover:theme-text-primary disabled:opacity-40"
        :disabled="loading"
        @click="fetch(true)"
      >
        <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': loading }" />
        Refresh the list
      </button>
    </div>
  </BaseModal>
</template>

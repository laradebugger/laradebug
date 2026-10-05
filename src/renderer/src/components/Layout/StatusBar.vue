<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { usePalette } from '../../composables/usePalette'
import { useProjectInfo } from '../../composables/useProjectInfo'
import EnvironmentBadge from '../UI/EnvironmentBadge.vue'

// What the app is talking to and whether it is busy: the 24 px line at the bottom of the window
const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const palette = usePalette()
const { refresh } = useProjectInfo()

const session = computed(() => sessionStore.activeSession)
const projectId = computed(() => projectStore.activeProject?.id ?? null)
const target = computed(() => session.value?.executionTarget ?? 'local')
watch(
  [projectId, target],
  ([id]) => {
    if (id) void refresh(id)
  },
  { immediate: true }
)

const info = computed(() => session.value?.projectInfo ?? null)
const infoText = computed(() => {
  if (!projectId.value) return ''
  const i = info.value
  if (!i) return '—'
  const db =
    i.connection === 'sqlite' ? i.database.slice(i.database.lastIndexOf('/') + 1) : i.database
  return `PHP ${i.php} · Laravel ${i.laravel} · ${i.connection} · ${db}`
})

// Running · N s, ticking while a run is in flight
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
watch(
  () => session.value?.isExecuting ?? false,
  (on) => {
    if (on && !ticker) ticker = setInterval(() => (now.value = Date.now()), 200)
    else if (!on && ticker) {
      clearInterval(ticker)
      ticker = null
    }
    now.value = Date.now()
  },
  { immediate: true }
)
onUnmounted(() => {
  if (ticker) clearInterval(ticker)
})
const state = computed<{ text: string; cls: string }>(() => {
  const s = session.value
  if (!s) return { text: '', cls: '' }
  if (s.isExecuting) {
    const seconds = ((now.value - (s.startedAt ?? now.value)) / 1000).toFixed(1)
    return { text: `Running · ${seconds} s`, cls: 'theme-accent' }
  }
  if (s.result && s.result.status === 'error') {
    return { text: 'Failed', cls: 'text-[var(--error-color)]' }
  }
  return { text: 'Ready', cls: 'text-[var(--success-color)]' }
})
</script>

<template>
  <div
    class="flex h-6 flex-none items-center gap-3.5 border-t theme-border px-3 font-mono text-[11px] theme-bg-secondary theme-text-muted"
  >
    <EnvironmentBadge />
    <span data-test="status-info" class="min-w-0 truncate" :title="info?.database">{{
      infoText
    }}</span>
    <button
      data-test="status-commands"
      type="button"
      class="ml-auto flex flex-none items-center gap-1.5 hover:theme-text-primary"
      title="Command palette ⌘K"
      @click="palette.open({})"
    >
      <kbd class="rounded-[3px] border theme-border px-1 text-[10px]">⌘K</kbd>commands
    </button>
    <span data-test="status-state" class="flex-none" :class="state.cls">{{ state.text }}</span>
  </div>
</template>

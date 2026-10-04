<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'

// While a turn runs: what the model is doing right now, how long it has been at it, and Stop
const ai = useAI()
const store = useAIStore()

const busy = computed(() => store.isWaiting || store.isStreaming)
const startedAt = ref(Date.now())
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
watch(
  busy,
  (on) => {
    if (on) {
      startedAt.value = Date.now()
      now.value = startedAt.value
      ticker = setInterval(() => (now.value = Date.now()), 1000)
    } else if (ticker) {
      clearInterval(ticker)
      ticker = null
    }
  },
  { immediate: true }
)
onUnmounted(() => {
  if (ticker) clearInterval(ticker)
})
const seconds = computed(() => Math.round((now.value - startedAt.value) / 1000))

const VERBS: Record<string, string> = {
  Read: 'Reading',
  read_file: 'Reading',
  Glob: 'Finding',
  Grep: 'Searching',
  search: 'Searching',
  list: 'Listing',
  Edit: 'Editing',
  MultiEdit: 'Editing',
  Write: 'Writing',
  Bash: 'Running',
  execute_tinker: 'Running in Tinker'
}
const text = computed(() => {
  const calling = [...store.streamingActivity].reverse().find((r) => r.status === 'calling')
  if (!calling) return store.isStreaming ? 'Answering' : 'Thinking'
  const verb = VERBS[calling.toolName] ?? calling.toolName
  const input = calling.input ?? {}
  const arg =
    typeof input.file_path === 'string'
      ? input.file_path.split('/').slice(-3).join('/')
      : typeof input.pattern === 'string'
        ? `"${input.pattern}"`
        : typeof input.command === 'string'
          ? input.command.slice(0, 40)
          : ''
  return arg && calling.toolName !== 'execute_tinker' ? `${verb} ${arg}` : verb
})
</script>

<template>
  <div
    v-if="busy"
    class="flex h-7 flex-none items-center gap-2 border-t theme-border px-3 text-[11px] theme-text-muted"
  >
    <span class="ai-strip-pulse flex-none"></span>
    <span data-test="status-text" class="min-w-0 truncate">{{ text }} · {{ seconds }} s</span>
    <button
      data-test="status-stop"
      type="button"
      class="ml-auto flex-none rounded px-1.5 py-0.5 hover:theme-bg-hover hover:theme-text-primary"
      title="Stop (Escape)"
      @click="ai.cancelStream()"
    >
      Stop <kbd class="font-mono text-[10px]">⎋</kbd>
    </button>
  </div>
</template>

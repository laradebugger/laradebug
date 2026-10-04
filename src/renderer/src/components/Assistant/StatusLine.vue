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
    class="flex h-8 flex-none items-center gap-2.5 border-t theme-border px-3 text-[11px] theme-bg-secondary"
  >
    <span data-test="status-pulse" class="status-pulse flex flex-none items-center gap-[3px]">
      <span></span><span></span><span></span>
    </span>
    <span data-test="status-text" class="min-w-0 truncate theme-text-primary"
      >{{ text }} <span class="theme-text-muted">· {{ seconds }} s</span></span
    >
    <button
      data-test="status-stop"
      type="button"
      class="ml-auto flex h-6 flex-none items-center gap-1.5 rounded-md border theme-border px-2.5 theme-text-primary hover:theme-bg-hover"
      title="Stop (Escape)"
      @click="ai.cancelStream()"
    >
      <span class="h-2 w-2 rounded-[1px] bg-current"></span>
      Stop
      <kbd class="font-mono text-[10px] theme-text-muted">esc</kbd>
    </button>
  </div>
</template>

<style>
/* Three accent dots, lit one after the other, so a long turn is visibly alive */
.status-pulse span {
  width: 5px;
  height: 5px;
  border-radius: 99px;
  background: var(--accent-color);
  animation: status-pulse 1.2s ease-in-out infinite;
}
.status-pulse span:nth-child(2) {
  animation-delay: 0.2s;
}
.status-pulse span:nth-child(3) {
  animation-delay: 0.4s;
}
@keyframes status-pulse {
  0%,
  100% {
    opacity: 0.25;
  }
  40% {
    opacity: 1;
  }
}
@media (prefers-reduced-motion: reduce) {
  .status-pulse span {
    animation: none;
    opacity: 0.8;
  }
}
</style>

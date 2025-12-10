<script setup lang="ts">
import { computed, ref, nextTick, watch } from 'vue'
import { X, Trash2, RotateCcw } from 'lucide-vue-next'
import { usePailStore, type PailLogEntry } from '../../stores/pailStore'

const pailStore = usePailStore()

const emit = defineEmits<{
  close: []
}>()

const logs = computed(() => pailStore.logs)
const logListRef = ref<HTMLDivElement | null>(null)

// Auto-scroll to bottom on new logs
watch(() => logs.value.length, () => {
  nextTick(() => {
    if (logListRef.value) {
      logListRef.value.scrollTop = logListRef.value.scrollHeight
    }
  })
})

function getLevelColor(level: PailLogEntry['level']): string {
  switch (level) {
    case 'debug':
      return 'text-zinc-400'
    case 'info':
      return 'text-blue-400'
    case 'notice':
      return 'text-cyan-400'
    case 'warning':
      return 'text-yellow-400'
    case 'error':
      return 'text-red-400'
    case 'critical':
      return 'text-red-500'
    case 'alert':
      return 'text-orange-500'
    case 'emergency':
      return 'text-red-600'
    default:
      return 'text-zinc-400'
  }
}

function getLevelBgColor(level: PailLogEntry['level']): string {
  switch (level) {
    case 'debug':
      return 'bg-zinc-500/20'
    case 'info':
      return 'bg-blue-500/20'
    case 'notice':
      return 'bg-cyan-500/20'
    case 'warning':
      return 'bg-yellow-500/20'
    case 'error':
      return 'bg-red-500/20'
    case 'critical':
      return 'bg-red-600/20'
    case 'alert':
      return 'bg-orange-500/20'
    case 'emergency':
      return 'bg-red-700/20'
    default:
      return 'bg-zinc-500/20'
  }
}

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function handleClear() {
  pailStore.clearLogs()
}

function handleToggleClearOnRun() {
  pailStore.toggleClearOnRun()
}
</script>

<template>
  <div class="flex flex-col h-full bg-zinc-900">
    <!-- Header -->
    <div class="flex items-center justify-between px-3 py-1.5 bg-black border-b border-zinc-800">
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium text-zinc-500 uppercase tracking-wider">Logs</span>
        <span
          v-if="logs.length > 0"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-500/20 text-blue-400"
        >
          {{ logs.length }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <!-- Clear on Run Toggle -->
        <button
          class="flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] transition-colors"
          :class="pailStore.clearOnRun
            ? 'bg-blue-500/20 text-blue-400 hover:bg-blue-500/30'
            : 'text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300'"
          @click="handleToggleClearOnRun"
          title="Toggle clear logs on run"
        >
          <RotateCcw class="w-3 h-3" />
          <span>Auto-clear</span>
        </button>

        <!-- Clear Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors disabled:opacity-30"
          @click="handleClear"
          :disabled="logs.length === 0"
          title="Clear all logs"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>

        <!-- Close Button -->
        <button
          class="w-6 h-6 mr-4 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
          @click="emit('close')"
          title="Close Logs panel"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div ref="logListRef" class="flex-1 overflow-auto p-2">
      <div v-if="logs.length === 0" class="flex items-center justify-center h-full text-zinc-500 text-sm">
        <div class="text-center">
          <p>No logs captured</p>
          <p class="text-xs text-zinc-600 mt-1">Logs will appear here when code is executed</p>
        </div>
      </div>

      <div v-else class="space-y-1">
        <div
          v-for="log in logs"
          :key="log.id"
          class="flex items-start gap-2 px-2 py-1 rounded font-mono text-xs"
          :class="getLevelBgColor(log.level)"
        >
          <!-- Timestamp -->
          <span class="text-zinc-500 flex-shrink-0 tabular-nums">
            {{ formatTimestamp(log.timestamp) }}
          </span>

          <!-- Level Badge -->
          <span
            class="px-1 py-0.5 rounded text-[10px] font-semibold uppercase flex-shrink-0"
            :class="getLevelColor(log.level)"
          >
            {{ log.level }}
          </span>

          <!-- Message -->
          <span class="text-zinc-300 break-words whitespace-pre-wrap flex-1">
            {{ log.message }}
          </span>
        </div>
      </div>
    </div>

    <!-- Status Bar -->
    <div class="flex items-center justify-between px-3 py-1 bg-zinc-800/50 border-t border-zinc-800 text-[10px]">
      <span class="text-zinc-500">
        {{ pailStore.isRunning ? 'Listening for logs...' : 'Not running' }}
      </span>
      <span v-if="pailStore.isEnabled" class="flex items-center gap-1 text-blue-400">
        <span class="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse"></span>
        Enabled
      </span>
    </div>
  </div>
</template>

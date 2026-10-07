<script setup lang="ts">
import { computed, ref, onMounted, watch } from 'vue'
import { useServiceStatusStore } from '../../stores/serviceStatusStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { RefreshCw } from 'lucide-vue-next'
import type { ServiceStatus } from '../../../../shared/types'

const props = defineProps<{
  projectPath: string | null
}>()

const emit = defineEmits<{
  (e: 'refresh'): void
}>()

const statusStore = useServiceStatusStore()
const settingsStore = useSettingsStore()

// Ollama status
const ollamaStatus = ref<ServiceStatus>('unknown')
const isOllamaProvider = computed(() => settingsStore.settings.ai?.provider === 'ollama')

async function checkOllamaStatus() {
  if (!isOllamaProvider.value) return

  ollamaStatus.value = 'checking'
  try {
    const result = await window.electronAPI.aiCheckOllamaStatus()
    ollamaStatus.value = result.running ? 'running' : 'stopped'
  } catch {
    ollamaStatus.value = 'stopped'
  }
}

// Check Ollama status on mount and when provider changes
onMounted(() => {
  if (isOllamaProvider.value) {
    checkOllamaStatus()
  }
})

watch(isOllamaProvider, (isOllama) => {
  if (isOllama) {
    checkOllamaStatus()
  } else {
    ollamaStatus.value = 'unknown'
  }
})

// Color classes based on status
function getStatusColor(status: ServiceStatus): string {
  switch (status) {
    case 'running':
      return 'theme-ok-bg'
    case 'stopped':
      return 'theme-err-bg'
    case 'checking':
      return 'theme-warn-bg animate-pulse'
    case 'unknown':
    default:
      return 'bg-[var(--text-muted)]'
  }
}

const ollamaTooltip = computed(() => {
  const baseUrl = settingsStore.settings.ai?.ollamaBaseUrl || 'http://localhost:11434'
  const status = ollamaStatus.value
  return `Ollama: ${status}\n${baseUrl}`
})

const indicators = computed(() => {
  const base = [
    {
      key: 'nginx',
      label: 'Nginx',
      status: statusStore.statuses.nginx,
      tooltip: statusStore.nginxTooltip
    },
    {
      key: 'database',
      label: 'DB',
      status: statusStore.statuses.database,
      tooltip: statusStore.databaseTooltip
    },
    {
      key: 'queue',
      label: 'Queue',
      status: statusStore.statuses.queue,
      tooltip: statusStore.queueTooltip
    },
    {
      key: 'cache',
      label: 'Cache',
      status: statusStore.statuses.cache,
      tooltip: statusStore.cacheTooltip
    }
  ]

  // Add Ollama indicator if it's the selected AI provider
  if (isOllamaProvider.value) {
    base.push({
      key: 'ollama',
      label: 'Ollama',
      status: ollamaStatus.value,
      tooltip: ollamaTooltip.value
    })
  }

  return base
})

function handleRefresh() {
  if (props.projectPath) {
    emit('refresh')
  }
  // Also refresh Ollama status
  if (isOllamaProvider.value) {
    checkOllamaStatus()
  }
}
</script>

<template>
  <div v-if="projectPath" class="flex items-center gap-2">
    <!-- Remote indicator badge -->
    <span
      v-if="statusStore.isRemote"
      class="text-[9px] font-semibold px-1.5 py-0.5 rounded theme-warn-soft theme-text-primary uppercase tracking-wider"
      :title="`Checking remote: ${statusStore.remoteLabel || 'Remote'}`"
    >
      {{ statusStore.remoteLabel || 'Remote' }}
    </span>

    <!-- Status Dots -->
    <div class="flex items-center gap-1.5">
      <div
        v-for="indicator in indicators"
        :key="indicator.key"
        class="flex items-center gap-1 group relative"
      >
        <div
          class="w-2 h-2 rounded-full transition-all duration-200"
          :class="getStatusColor(indicator.status)"
        ></div>
        <span class="text-[10px] font-medium theme-text-muted">{{ indicator.label }}</span>

        <!-- Tooltip -->
        <div
          class="absolute top-full left-1/2 -translate-x-1/2 mt-2 px-2 py-1 rounded text-[10px] theme-bg-tertiary theme-text-primary whitespace-pre-line opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 border theme-border shadow-lg min-w-max"
        >
          {{ indicator.tooltip }}
        </div>
      </div>
    </div>

    <!-- Refresh Button -->
    <button
      class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors"
      :class="{ 'animate-spin': statusStore.isChecking }"
      :disabled="statusStore.isChecking"
      @click="handleRefresh"
      title="Refresh service status"
    >
      <RefreshCw class="w-3 h-3" />
    </button>
  </div>
</template>

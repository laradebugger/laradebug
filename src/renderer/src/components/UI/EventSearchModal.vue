<script setup lang="ts">
import { ref, computed } from 'vue'
import {
  X,
  Search,
  Clock,
  MessageSquare,
  Code,
  Table,
  AlertTriangle,
  Timer,
  Palette,
  FileText
} from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import type {
  ModalInstance,
  PanelType,
  SQLQuery,
  DebuggerEvent,
  PailLogEntry,
  HttpRequest
} from '../../../../shared/types'

interface SearchModalPayload {
  items: Array<SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest>
  panelType: PanelType
  title: string
}

const props = defineProps<{
  modal: ModalInstance
}>()

const { popModal, pushDetailModal, getZIndex } = useModalStack()

const searchQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)

const zIndex = computed(() => getZIndex(props.modal.id))

// Extract items from modal data
const payload = computed(() => props.modal.data as unknown as SearchModalPayload)
const items = computed(() => payload.value.items || [])
const panelType = computed(() => payload.value.panelType || props.modal.panelType)

// Filter items based on search query
const filteredItems = computed(() => {
  if (!searchQuery.value.trim()) return items.value
  const query = searchQuery.value.toLowerCase()

  return items.value.filter((item) => {
    const excerpt = getExcerpt(item)
    return excerpt.toLowerCase().includes(query)
  })
})

function getExcerpt(item: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest): string {
  switch (panelType.value) {
    case 'sql': {
      const query = item as SQLQuery
      return query.query.substring(0, 100) + (query.query.length > 100 ? '...' : '')
    }
    case 'debugger': {
      const event = item as DebuggerEvent
      if (event.label) return `[${event.type}] ${event.label}`
      const content = event.content
      if (typeof content === 'string') return content.substring(0, 80)
      try {
        const str = JSON.stringify(content)
        return str.substring(0, 80) + (str.length > 80 ? '...' : '')
      } catch {
        return `[${event.type}]`
      }
    }
    case 'pail': {
      const entry = item as PailLogEntry
      return entry.message.substring(0, 100) + (entry.message.length > 100 ? '...' : '')
    }
    case 'http': {
      const request = item as HttpRequest
      try {
        const url = new URL(request.url)
        return `[${request.method}] ${url.pathname} → ${request.statusCode || 'pending'}`
      } catch {
        return `[${request.method}] ${request.url}`
      }
    }
    default:
      return ''
  }
}

function getTimestamp(item: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest): string {
  switch (panelType.value) {
    case 'sql': {
      const query = item as SQLQuery
      return `${query.time.toFixed(2)}ms`
    }
    case 'debugger': {
      const event = item as DebuggerEvent
      return new Date(event.timestamp).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    }
    case 'pail': {
      const entry = item as PailLogEntry
      return new Date(entry.timestamp).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    }
    case 'http': {
      const request = item as HttpRequest
      return new Date(request.timestamp).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    }
    default:
      return ''
  }
}

function getTitle(
  item: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest,
  index: number
): string {
  switch (panelType.value) {
    case 'sql':
      return `SQL Query #${index + 1}`
    case 'debugger': {
      const event = item as DebuggerEvent
      return `Debug: ${event.type}${event.label ? ` (${event.label})` : ''}`
    }
    case 'pail': {
      const entry = item as PailLogEntry
      return `Log: ${entry.level.toUpperCase()}`
    }
    case 'http': {
      const request = item as HttpRequest
      try {
        const url = new URL(request.url)
        return `${request.method} ${url.pathname}`
      } catch {
        return `${request.method} ${request.url}`
      }
    }
    default:
      return 'Item'
  }
}

function handleItemClick(
  item: SQLQuery | DebuggerEvent | PailLogEntry | HttpRequest,
  index: number
) {
  const title = getTitle(item, index)
  pushDetailModal(panelType.value, item, title, index)
}

function handleClose() {
  popModal(props.modal.id)
}

// Badge/icon helpers
function getLevelColor(level: string): string {
  switch (level) {
    case 'debug':
      return 'bg-zinc-500/20 text-zinc-400'
    case 'info':
      return 'bg-blue-500/20 text-blue-400'
    case 'notice':
      return 'bg-cyan-500/20 text-cyan-400'
    case 'warning':
      return 'bg-yellow-500/20 text-yellow-400'
    case 'error':
      return 'bg-red-500/20 text-red-400'
    case 'critical':
      return 'bg-red-600/20 text-red-500'
    case 'alert':
      return 'bg-orange-500/20 text-orange-500'
    case 'emergency':
      return 'bg-red-700/20 text-red-600'
    default:
      return 'bg-zinc-500/20 text-zinc-400'
  }
}

function getMethodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/20 text-emerald-400'
    case 'POST':
      return 'bg-blue-500/20 text-blue-400'
    case 'PUT':
    case 'PATCH':
      return 'bg-amber-500/20 text-amber-400'
    case 'DELETE':
      return 'bg-red-500/20 text-red-400'
    default:
      return 'bg-zinc-500/20 text-zinc-400'
  }
}

function getStatusColor(status: number | null): string {
  if (status === null) return 'text-zinc-500'
  if (status >= 200 && status < 300) return 'text-emerald-400'
  if (status >= 300 && status < 400) return 'text-blue-400'
  if (status >= 400 && status < 500) return 'text-amber-400'
  if (status >= 500) return 'text-red-400'
  return 'text-zinc-400'
}

function getEventIcon(type: string) {
  switch (type) {
    case 'log':
    case 'custom':
      return MessageSquare
    case 'dump':
      return Code
    case 'table':
      return Table
    case 'exception':
      return AlertTriangle
    case 'measure':
      return Timer
    case 'color':
      return Palette
    case 'caller':
    case 'trace':
      return FileText
    default:
      return MessageSquare
  }
}

function getEventColor(type: string): string {
  switch (type) {
    case 'exception':
      return 'text-red-400'
    case 'dump':
      return 'text-cyan-400'
    case 'table':
      return 'text-purple-400'
    case 'measure':
      return 'text-orange-400'
    case 'color':
      return 'text-pink-400'
    default:
      return 'text-emerald-400'
  }
}
</script>

<template>
  <div
    class="fixed inset-0 flex items-center justify-center p-4"
    :style="{ zIndex }"
    @click.self="handleClose"
  >
    <div
      class="theme-bg-secondary border theme-border rounded-lg shadow-2xl w-full max-w-2xl max-h-[80vh] flex flex-col overflow-hidden"
    >
      <!-- Header -->
      <div
        class="flex items-center justify-between px-4 py-3 border-b theme-border theme-bg-primary"
      >
        <div class="flex items-center gap-3">
          <h2 class="text-sm font-semibold theme-text-primary">{{ modal.title }}</h2>
          <span class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-blue-500/20 text-blue-400">
            {{ filteredItems.length }} / {{ items.length }}
          </span>
        </div>

        <div class="flex items-center gap-2">
          <!-- Search -->
          <div class="relative flex items-center">
            <Search class="absolute left-2 w-3.5 h-3.5 theme-text-muted" />
            <input
              ref="searchInputRef"
              v-model="searchQuery"
              type="text"
              placeholder="Search events..."
              class="w-56 pl-7 pr-3 py-1 text-xs rounded theme-bg-tertiary border theme-border theme-text-primary placeholder:theme-text-muted focus:outline-none focus:border-accent"
            />
          </div>

          <!-- Close Button -->
          <button
            class="w-7 h-7 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            @click="handleClose"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
      </div>

      <!-- Content -->
      <div class="flex-1 overflow-auto">
        <div
          v-if="filteredItems.length === 0"
          class="flex items-center justify-center h-40 theme-text-muted text-sm"
        >
          <span v-if="searchQuery">No results for "{{ searchQuery }}"</span>
          <span v-else>No events</span>
        </div>

        <div v-else class="[&>*+*]:border-t [&>*+*]:border-[var(--border-color)]">
          <div
            v-for="(item, index) in filteredItems"
            :key="index"
            class="px-4 py-3 hover:theme-bg-hover cursor-pointer transition-colors"
            @click="handleItemClick(item, index)"
          >
            <div class="flex items-start gap-3">
              <!-- Index/Badge -->
              <div class="flex-shrink-0 pt-0.5">
                <!-- SQL -->
                <span
                  v-if="panelType === 'sql'"
                  class="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-500/20 text-blue-400"
                >
                  {{ index + 1 }}
                </span>

                <!-- Debugger -->
                <component
                  v-else-if="panelType === 'debugger'"
                  :is="getEventIcon((item as DebuggerEvent).type)"
                  class="w-4 h-4"
                  :class="getEventColor((item as DebuggerEvent).type)"
                />

                <!-- Pail -->
                <span
                  v-else-if="panelType === 'pail'"
                  class="px-1.5 py-0.5 text-[10px] font-medium rounded uppercase"
                  :class="getLevelColor((item as PailLogEntry).level)"
                >
                  {{ (item as PailLogEntry).level }}
                </span>

                <!-- HTTP -->
                <span
                  v-else-if="panelType === 'http'"
                  class="px-1.5 py-0.5 text-[10px] font-medium rounded"
                  :class="getMethodColor((item as HttpRequest).method)"
                >
                  {{ (item as HttpRequest).method }}
                </span>
              </div>

              <!-- Content -->
              <div class="flex-1 min-w-0">
                <div class="text-xs theme-text-primary font-mono truncate">
                  {{ getExcerpt(item) }}
                </div>

                <!-- Additional info row -->
                <div class="flex items-center gap-2 mt-1">
                  <span class="text-[10px] theme-text-muted flex items-center gap-1">
                    <Clock class="w-3 h-3" />
                    {{ getTimestamp(item) }}
                  </span>

                  <!-- HTTP status -->
                  <span
                    v-if="panelType === 'http'"
                    class="text-[10px] font-medium"
                    :class="getStatusColor((item as HttpRequest).statusCode)"
                  >
                    {{ (item as HttpRequest).statusCode || 'pending' }}
                  </span>

                  <!-- Debugger label -->
                  <span
                    v-if="panelType === 'debugger' && (item as DebuggerEvent).label"
                    class="px-1 py-0.5 text-[10px] rounded bg-amber-500/20 text-amber-400"
                  >
                    {{ (item as DebuggerEvent).label }}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { X, Trash2, MessageSquare, Code, Table, AlertTriangle, Timer, Palette, FileText } from 'lucide-vue-next'
import { useRayStore, type RayEvent } from '../../stores/rayStore'

const rayStore = useRayStore()

const emit = defineEmits<{
  close: []
}>()

const events = computed(() => rayStore.events)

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

function formatTimestamp(timestamp: string): string {
  const date = new Date(timestamp)
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  })
}

function formatContent(event: RayEvent): string {
  const content = event.content
  if (content === null) return 'null'
  if (content === undefined) return 'undefined'
  if (typeof content === 'string') return content
  if (typeof content === 'number' || typeof content === 'boolean') return String(content)
  try {
    return JSON.stringify(content, null, 2)
  } catch {
    return String(content)
  }
}

function getOriginPath(event: RayEvent): string | null {
  if (!event.origin?.file) return null
  const file = event.origin.file
  const line = event.origin.line_number
  // Shorten the path to show only the last two segments
  const parts = file.split('/')
  const shortPath = parts.slice(-2).join('/')
  return line ? `${shortPath}:${line}` : shortPath
}

function handleClear() {
  rayStore.clearEvents()
}
</script>

<template>
  <div class="flex flex-col h-full bg-zinc-900">
    <!-- Header -->
    <div class="flex items-center justify-between px-3 py-1.5 bg-black border-b border-zinc-800">
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium text-zinc-500 uppercase tracking-wider">Ray Events</span>
        <span
          v-if="events.length > 0"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-emerald-500/20 text-emerald-400"
        >
          {{ events.length }}
        </span>
      </div>
      <div class="flex items-center gap-2">
        <!-- Clear Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors disabled:opacity-30"
          @click="handleClear"
          :disabled="events.length === 0"
          title="Clear all events"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>

        <!-- Close Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
          @click="emit('close')"
          title="Close Ray panel"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div class="flex-1 overflow-auto p-3">
      <div v-if="events.length === 0" class="flex items-center justify-center h-full text-zinc-500 text-sm">
        <span>No Ray events captured</span>
      </div>

      <div v-else class="space-y-2">
        <div
          v-for="event in events"
          :key="event.id"
          class="rounded-lg border border-zinc-800 overflow-hidden bg-zinc-900/50"
        >
          <!-- Event Header -->
          <div class="flex items-center justify-between px-3 py-1.5 bg-zinc-800/50 border-b border-zinc-700">
            <div class="flex items-center gap-2">
              <component
                :is="getEventIcon(event.type)"
                class="w-3.5 h-3.5"
                :class="getEventColor(event.type)"
              />
              <span class="text-[10px] font-medium uppercase" :class="getEventColor(event.type)">
                {{ event.type }}
              </span>
              <span v-if="event.label" class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-amber-500/20 text-amber-400">
                {{ event.label }}
              </span>
            </div>
            <span class="text-[10px] text-zinc-500 font-mono">
              {{ formatTimestamp(event.timestamp) }}
            </span>
          </div>

          <!-- Event Content -->
          <pre class="p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-words m-0 text-zinc-300 max-h-48 overflow-auto">{{ formatContent(event) }}</pre>

          <!-- Origin -->
          <div
            v-if="getOriginPath(event)"
            class="px-3 py-1.5 bg-zinc-800/30 border-t border-zinc-700 text-[10px] text-zinc-500 font-mono"
          >
            {{ getOriginPath(event) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

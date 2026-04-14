<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from 'vue'
import { RefreshCw, Clock, Timer, RotateCcw } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { formatDistanceToNow, format, isToday, isYesterday } from 'date-fns'
import type { ActivityTimelineEntry } from '@shared/types'

const databaseStore = useDatabaseStore()

const hasLoaded = ref(false)

async function runLoad() {
  hasLoaded.value = true
  await databaseStore.loadActivity()
}

// Auto-refresh interval
let refreshInterval: ReturnType<typeof setInterval> | null = null

// Group entries by day
const groupedEntries = computed(() => {
  const groups = new Map<string, ActivityTimelineEntry[]>()

  for (const entry of databaseStore.activityEntries) {
    const date = new Date(entry.timestamp)
    let groupKey: string

    if (isToday(date)) {
      groupKey = 'Today'
    } else if (isYesterday(date)) {
      groupKey = 'Yesterday'
    } else {
      groupKey = format(date, 'MMM d, yyyy')
    }

    if (!groups.has(groupKey)) {
      groups.set(groupKey, [])
    }
    groups.get(groupKey)!.push(entry)
  }

  return groups
})

function handleEntryClick(entry: ActivityTimelineEntry) {
  databaseStore.navigateToRecord(entry.tableName, entry.recordId)
}

function formatTime(timestamp: string): string {
  try {
    return formatDistanceToNow(new Date(timestamp), { addSuffix: true })
  } catch {
    return timestamp
  }
}

// Setup auto-refresh
watch(
  () => databaseStore.activityAutoRefresh,
  (enabled) => {
    if (enabled) {
      refreshInterval = setInterval(() => {
        runLoad()
      }, 30000)
    } else if (refreshInterval) {
      clearInterval(refreshInterval)
      refreshInterval = null
    }
  }
)

onUnmounted(() => {
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
})
</script>

<template>
  <div class="flex flex-col h-full">
    <!-- Controls -->
    <div class="flex items-center gap-1.5 p-2 border-b theme-border">
      <div
        class="flex items-center rounded theme-bg-secondary overflow-hidden"
        style="border: 1px solid var(--border-color)"
      >
        <input
          type="number"
          :value="databaseStore.activityTimeRange"
          min="1"
          class="w-10 text-[10px] px-1.5 py-1 bg-transparent focus:outline-none text-center appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none theme-text-primary border-none outline-none"
          @change="
            databaseStore.setActivityTimeRange(
              Math.max(1, Number(($event.target as HTMLInputElement).value) || 1)
            )
          "
        />
        <div class="w-px h-4 opacity-30" style="background: var(--border-color)" />
        <select
          :value="databaseStore.activityTimeUnit"
          class="text-[10px] px-1.5 py-1 bg-transparent focus:outline-none theme-text-primary cursor-pointer border-none outline-none"
          @change="
            databaseStore.setActivityTimeUnit(
              ($event.target as HTMLSelectElement).value as 'minutes' | 'hours' | 'days'
            )
          "
        >
          <option value="minutes">min</option>
          <option value="hours">hrs</option>
          <option value="days">days</option>
        </select>
      </div>

      <div class="flex-1" />

      <!-- Manual refresh button -->
      <button
        class="p-1 rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
        title="Refresh"
        :disabled="databaseStore.isLoadingActivity"
        @click="runLoad()"
      >
        <RotateCcw
          :class="['w-3.5 h-3.5', databaseStore.isLoadingActivity ? 'animate-spin' : '']"
        />
      </button>

      <!-- Auto-refresh toggle -->
      <button
        class="p-1 rounded transition-colors"
        :class="[
          databaseStore.activityAutoRefresh
            ? 'bg-green-500/20 text-green-400'
            : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
        ]"
        :title="
          databaseStore.activityAutoRefresh
            ? 'Auto-refresh ON (30s) - Click to disable'
            : 'Enable auto-refresh (30s)'
        "
        @click="databaseStore.toggleActivityAutoRefresh()"
      >
        <Timer class="w-3.5 h-3.5" />
      </button>
    </div>

    <!-- Timeline -->
    <div class="flex-1 overflow-y-auto">
      <!-- Loading state -->
      <div v-if="databaseStore.isLoadingActivity" class="p-4 text-center">
        <RefreshCw class="w-4 h-4 animate-spin mx-auto theme-text-muted" />
        <div class="text-[10px] theme-text-muted mt-1">Loading activity...</div>
      </div>

      <!-- Error state -->
      <div v-else-if="databaseStore.activityError" class="p-3 text-center text-[10px] text-red-400">
        {{ databaseStore.activityError }}
      </div>

      <!-- Empty state -->
      <div
        v-else-if="databaseStore.activityEntries.length === 0"
        class="p-4 text-center text-[10px] theme-text-muted"
      >
        {{ hasLoaded ? 'No activity in the selected time range' : 'Click refresh to load activity' }}
      </div>

      <!-- Activity list -->
      <div v-else class="py-1">
        <div v-for="[day, entries] in groupedEntries" :key="day" class="mb-2">
          <!-- Day header -->
          <div
            class="px-3 py-1 text-[9px] font-semibold theme-text-muted uppercase tracking-wide sticky top-0 theme-bg-primary"
          >
            {{ day }}
          </div>

          <!-- Entries for this day -->
          <div
            v-for="entry in entries"
            :key="`${entry.tableName}-${entry.recordId}-${entry.timestamp}`"
            class="px-3 py-1.5 hover:theme-bg-hover cursor-pointer flex items-start gap-2 transition-colors"
            @click="handleEntryClick(entry)"
          >
            <Clock class="w-3 h-3 mt-0.5 theme-text-muted flex-shrink-0" />
            <div class="flex-1 min-w-0">
              <div class="text-[11px] theme-text-primary truncate">
                {{ entry.tableName }}
                <span class="theme-text-muted">#{{ entry.recordId }}</span>
              </div>
              <div class="flex items-center gap-2 text-[10px]">
                <span
                  :class="[
                    'px-1 rounded text-[9px]',
                    entry.eventType === 'created'
                      ? 'bg-green-500/20 text-green-400'
                      : 'bg-blue-500/20 text-blue-400'
                  ]"
                >
                  {{ entry.eventType }}
                </span>
                <span class="theme-text-muted" :title="entry.timestamp">
                  {{ formatTime(entry.timestamp) }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

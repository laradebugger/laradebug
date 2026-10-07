<script setup lang="ts">
import { ref, computed } from 'vue'
import { Play, Square, ChevronDown, Check } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { loadActivity, cancelActivity, activityTables } from '../../stores/database/activityTab'
import BaseModal from '../UI/BaseModal.vue'

// What changed across the database in a range: nothing loads until Load; a few tables per call,
// cancellable, slow tables skipped with a retry; a row opens the table at that record
const databaseStore = useDatabaseStore()
const tab = computed(() => databaseStore.activityTab)
const UNITS = ['seconds', 'minutes', 'hours', 'days'] as const
const unitOpen = ref(false)
const unitButton = ref<HTMLElement | null>(null)

const amount = computed({
  get: () => String(tab.value?.range ?? 1),
  set: (v: string) => {
    const n = parseInt(v, 10)
    if (tab.value && !Number.isNaN(n) && n > 0) tab.value.range = n
  }
})
function pickUnit(unit: (typeof UNITS)[number]) {
  unitOpen.value = false
  if (tab.value) tab.value.unit = unit
}

const loading = computed(() => tab.value?.status === 'loading')
const slow = computed(() => (tab.value?.skipped ?? []).filter((s) => s.reason === 'slow'))
const errored = computed(() => (tab.value?.skipped ?? []).filter((s) => s.reason === 'error'))
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
const progress = computed(() => {
  const t = tab.value
  if (!t || !t.progress) return ''
  const { done, total, ms } = t.progress
  if (t.status === 'loading') return `${done} of ${total} tables · ${seconds(ms)}`
  if (t.status === 'cancelled') return `cancelled after ${done} of ${total}`
  return `${total} tables · ${seconds(ms)}`
})

function load(tables = activityTables(databaseStore.tables), append = false) {
  const ctx = databaseStore.connectionContext
  if (!ctx || !tab.value) return
  void loadActivity(ctx, tab.value, tables, { append })
}
function retrySkipped() {
  load(
    (tab.value?.skipped ?? []).map((s) => s.table),
    true
  )
}

/** `2 min ago` for the when column, the full timestamp on hover */
function relative(timestamp: string): string {
  const then = new Date(timestamp.replace(' ', 'T')).getTime()
  if (Number.isNaN(then)) return timestamp
  const s = Math.max(0, Math.round((Date.now() - then) / 1000))
  if (s < 60) return `${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}
</script>

<template>
  <div v-if="tab" class="flex min-h-0 flex-1 flex-col">
    <div
      data-test="activity-toolbar"
      class="flex h-[var(--panel-header)] flex-none items-center gap-2 border-b theme-border px-3 text-xs theme-bg-primary"
    >
      <span class="font-medium theme-text-primary">Activity</span>
      <span class="flex items-center gap-1">
        <input
          v-model="amount"
          data-test="range-amount"
          type="number"
          min="1"
          aria-label="Range"
          class="input-bare h-6 w-12 rounded border theme-edge px-1.5 text-center font-mono theme-bg-primary theme-text-primary [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none focus:theme-edge-focus"
          :disabled="loading"
        />
        <button
          ref="unitButton"
          data-test="range-unit"
          type="button"
          class="flex h-6 items-center gap-1 rounded border theme-border px-2 theme-bg-primary theme-text-secondary hover:theme-text-primary disabled:opacity-50"
          :disabled="loading"
          :aria-expanded="unitOpen"
          @click="unitOpen = true"
        >
          {{ tab.unit }} <ChevronDown class="h-3 w-3" />
        </button>
      </span>
      <button
        v-if="loading"
        data-test="cancel-activity"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 theme-text-secondary hover:theme-text-primary"
        @click="cancelActivity(tab)"
      >
        <Square class="h-3 w-3" /> Cancel
      </button>
      <button
        v-else
        data-test="load-activity"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2.5 font-semibold theme-accent-bg disabled:opacity-60"
        :style="{ color: 'var(--accent-text)' }"
        :disabled="!databaseStore.connectionContext"
        @click="load()"
      >
        <Play class="h-3 w-3" /> Load
      </button>
      <span
        v-if="progress"
        data-test="activity-progress"
        class="font-mono text-[11px] theme-text-muted"
        >{{ progress }}</span
      >
      <span
        v-if="!loading && tab.skipped.length"
        data-test="activity-skipped"
        class="flex items-center gap-1.5 text-[11px] theme-text-muted"
      >
        <template v-if="slow.length"
          >skipped {{ slow.length }} slow {{ slow.length === 1 ? 'table' : 'tables' }}</template
        >
        <template v-if="slow.length && errored.length"> · </template>
        <template v-if="errored.length"
          >{{ errored.length }} failed<span class="sr-only">{{
            errored.map((e) => `${e.table}: ${e.message}`).join('; ')
          }}</span></template
        >
        <button
          data-test="retry-skipped"
          type="button"
          class="theme-accent hover:underline"
          @click="retrySkipped"
        >
          retry
        </button>
      </span>
      <span
        v-if="!loading && tab.limited.length"
        class="text-[11px] theme-text-muted"
        :title="tab.limited.join(', ')"
      >
        · limited
      </span>
    </div>

    <div class="min-h-0 flex-1 overflow-auto">
      <div
        v-if="tab.status === 'idle'"
        class="flex h-full flex-col items-center justify-center gap-1 theme-text-muted"
      >
        <p class="text-sm">Set a range and press Load to see what changed.</p>
        <p class="text-xs opacity-70">
          {{ activityTables(databaseStore.tables).length }} tables have timestamps
        </p>
      </div>
      <div
        v-else-if="tab.status !== 'loading' && tab.entries.length === 0"
        class="flex h-full items-center justify-center theme-text-muted"
      >
        <p class="text-sm">Nothing changed in the last {{ tab.range }} {{ tab.unit }}</p>
      </div>
      <table v-else class="w-full border-collapse font-mono text-xs">
        <thead class="sticky top-0 z-10">
          <tr class="theme-bg-secondary">
            <th
              class="border-b theme-border px-3 py-2 text-left font-sans text-[10px] font-medium uppercase tracking-[.06em] theme-text-muted"
            >
              table
            </th>
            <th
              class="border-b theme-border px-3 py-2 text-left font-sans text-[10px] font-medium uppercase tracking-[.06em] theme-text-muted"
            >
              record
            </th>
            <th
              class="border-b theme-border px-3 py-2 text-left font-sans text-[10px] font-medium uppercase tracking-[.06em] theme-text-muted"
            >
              event
            </th>
            <th
              class="border-b theme-border px-3 py-2 text-left font-sans text-[10px] font-medium uppercase tracking-[.06em] theme-text-muted"
            >
              when
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="(e, i) in tab.entries"
            :key="`${e.tableName}-${e.recordId}-${e.eventType}-${i}`"
            data-test="activity-row"
            class="cursor-pointer border-b theme-border hover:theme-bg-hover"
            @click="databaseStore.navigateToRecord(e.tableName, e.recordId)"
          >
            <td class="px-3 py-1.5 theme-text-primary">{{ e.tableName }}</td>
            <td class="px-3 py-1.5 theme-text-secondary">#{{ e.recordId }}</td>
            <td
              class="px-3 py-1.5"
              :class="e.eventType === 'created' ? 'event-created' : 'event-updated'"
            >
              {{ e.eventType }}
            </td>
            <td class="px-3 py-1.5 theme-text-muted" :title="e.timestamp">
              {{ relative(e.timestamp) }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <BaseModal
      v-if="unitOpen"
      :open="unitOpen"
      title="Range unit"
      size="xs"
      :anchor-el="unitButton"
      initial-focus="[aria-checked=true]"
      @close="unitOpen = false"
    >
      <div class="p-1.5" role="menu">
        <button
          v-for="u in UNITS"
          :key="u"
          :data-test="`unit-${u}`"
          type="button"
          role="menuitemradio"
          :aria-checked="u === tab.unit"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
          @click="pickUnit(u)"
        >
          <Check class="h-3.5 w-3.5" :class="u === tab.unit ? 'theme-accent' : 'opacity-0'" />
          {{ u }}
        </button>
      </div>
    </BaseModal>
  </div>
</template>

<style scoped>
.event-created {
  color: var(--success-color);
}
.event-updated {
  color: var(--info-color, var(--accent-color));
}
</style>

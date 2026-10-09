<script setup lang="ts">
import { computed, ref } from 'vue'
import { useAI } from '../../composables/useAI'
import { useFileStore } from '../../stores/fileStore'
import { useHttpStore } from '../../stores/httpStore'
import { usePailStore } from '../../stores/pailStore'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useHistoryStore } from '../../stores/historyStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { usePalette } from '../../composables/usePalette'
import BaseModal from '../UI/BaseModal.vue'

// The + menu: what can be attached besides the delta — open files, requests, logs, dumps, earlier runs
defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: [] }>()

const ai = useAI()
const fileStore = useFileStore()
const httpStore = useHttpStore()
const pailStore = usePailStore()
const debuggerStore = useDebuggerStore()
const historyStore = useHistoryStore()
const databaseStore = useDatabaseStore()
const palette = usePalette()

// + table…: the drawer's tables, filtered as you type
const tableQuery = ref('')
const tables = computed(() => {
  const q = tableQuery.value.trim().toLowerCase()
  return databaseStore.tables
    .map((t) => t.name)
    .filter((n) => !q || n.toLowerCase().includes(q))
    .slice(0, 12)
})

const LAST = 10
const requests = computed(() => [...httpStore.requests].reverse().slice(0, LAST))
const logs = computed(() => [...pailStore.logs].reverse().slice(0, LAST))
const dumps = computed(() => [...debuggerStore.events].reverse().slice(0, LAST))

function done(fn: () => void | Promise<void>) {
  void fn()
  emit('close')
}
function otherFile() {
  // The palette opens the file as a tab; it is then in the open-file list above
  emit('close')
  palette.open({ group: 'files' })
}
const short = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n)}…` : s)
</script>

<template>
  <BaseModal :open="open" title="Attach" size="sm" anchor="top" @close="emit('close')">
    <div class="p-1 text-xs">
      <div class="px-2 py-1 text-[10px] uppercase tracking-[.08em] theme-text-muted">Files</div>
      <button
        v-for="f in fileStore.openFiles"
        :key="f.path"
        :data-test="`attach-file-${f.path}`"
        type="button"
        class="btn-row block w-full truncate rounded px-2 py-1 text-left font-mono"
        @click="done(() => ai.attachFile(f.path))"
      >
        {{ f.name }}
      </button>
      <button
        data-test="attach-other-file"
        type="button"
        class="btn-row block w-full rounded px-2 py-1 text-left"
        @click="otherFile"
      >
        Other file…
      </button>
      <!-- anywhere on disk: text, images, PDFs (main reads them) -->
      <button
        data-test="attach-disk"
        type="button"
        class="btn-row block w-full rounded px-2 py-1 text-left"
        @click="done(ai.attachFromDisk)"
      >
        From disk…
      </button>

      <template v-if="requests.length">
        <div class="px-2 py-1 text-[10px] uppercase tracking-[.08em] theme-text-muted">
          Requests
        </div>
        <button
          v-for="r in requests"
          :key="r.id"
          :data-test="`attach-request-${r.id}`"
          type="button"
          class="btn-row block w-full truncate rounded px-2 py-1 text-left font-mono"
          @click="done(() => ai.attachRequest(r))"
        >
          {{ r.method }} {{ short(r.url.replace(/^https?:\/\//, '')) }}
        </button>
      </template>

      <template v-if="logs.length">
        <div class="px-2 py-1 text-[10px] uppercase tracking-[.08em] theme-text-muted">Logs</div>
        <button
          v-for="l in logs"
          :key="l.id"
          :data-test="`attach-log-${l.id}`"
          type="button"
          class="btn-row block w-full truncate rounded px-2 py-1 text-left font-mono"
          @click="done(() => ai.attachLog(l))"
        >
          {{ l.level.toUpperCase() }} {{ short(l.message) }}
        </button>
      </template>

      <template v-if="dumps.length">
        <div class="px-2 py-1 text-[10px] uppercase tracking-[.08em] theme-text-muted">Dumps</div>
        <button
          v-for="d in dumps"
          :key="d.id"
          :data-test="`attach-dump-${d.id}`"
          type="button"
          class="btn-row block w-full truncate rounded px-2 py-1 text-left font-mono"
          @click="done(() => ai.attachDump(d))"
        >
          {{ short(d.label || d.type) }}
        </button>
      </template>

      <template v-if="databaseStore.tables.length">
        <div class="mt-1 border-t theme-border px-2 pb-1 pt-2">
          <div
            class="flex items-center gap-2 text-[10px] uppercase tracking-[.08em] theme-text-muted"
          >
            <span>Table</span>
            <input
              v-model="tableQuery"
              data-test="attach-tables-filter"
              type="text"
              placeholder="Filter…"
              class="input-bare h-5 min-w-0 flex-1 rounded border theme-edge px-1.5 text-[11px] normal-case tracking-normal theme-bg-primary theme-text-primary focus:theme-edge-focus"
            />
          </div>
        </div>
        <button
          v-for="name in tables"
          :key="name"
          :data-test="`attach-table-${name}`"
          type="button"
          class="btn-row block w-full truncate rounded px-2 py-1 text-left font-mono"
          @click="done(() => ai.attachTable(name))"
        >
          {{ name }}
        </button>
      </template>

      <div class="mt-1 border-t theme-border pt-1">
        <button
          data-test="attach-earlier-runs"
          type="button"
          class="btn-row block w-full rounded px-2 py-1 text-left"
          :disabled="historyStore.entries.length === 0"
          @click="done(() => ai.attachEarlierRuns())"
        >
          Earlier runs · {{ historyStore.entries.length }}
        </button>
      </div>
    </div>
  </BaseModal>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { Loader2, Plus, History, Check } from 'lucide-vue-next'
import type { SqlTab } from '../../stores/database/tabs'
import type { TableDescription } from '@shared/types'
import { tablesIn } from '@shared/sql'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useAI } from '../../composables/useAI'
import { proposeSql } from '../../stores/database/sqlTab'
import BaseModal from '../UI/BaseModal.vue'

// One line under the SQL editor: ask the data; the tables the query names go along as chips,
// plus any added; earlier asks of this tab are a click away
const props = defineProps<{ tab: SqlTab }>()
const databaseStore = useDatabaseStore()
const ai = useAI()

const text = ref('')
const addOpen = ref(false)
const earlierOpen = ref(false)
const addButton = ref<HTMLElement | null>(null)
const earlierButton = ref<HTMLElement | null>(null)

const connected = computed(() => !!databaseStore.connectionContext)
const known = computed(() => databaseStore.tables.map((t) => t.name))
const named = computed(() => tablesIn(props.tab.sql).filter((t) => known.value.includes(t)))
const tables = computed(() => [
  ...named.value,
  ...props.tab.askTables.filter((t) => !named.value.includes(t))
])
const addable = computed(() => known.value.filter((t) => !tables.value.includes(t)))
const earlier = computed(() => props.tab.proposals.length)

function addTable(name: string): void {
  addOpen.value = false
  if (!props.tab.askTables.includes(name)) props.tab.askTables = [...props.tab.askTables, name]
}
function removeTable(name: string): void {
  props.tab.askTables = props.tab.askTables.filter((t) => t !== name)
}
function showEarlier(index: number): void {
  earlierOpen.value = false
  props.tab.shown = index
}

async function send(): Promise<void> {
  const ask = text.value.trim()
  const ctx = databaseStore.connectionContext
  if (!ask || !ctx || props.tab.asking) return
  text.value = ''
  // busy from here: describing the tables comes first, and a second Enter must not send again
  props.tab.asking = true
  const descriptions = (await Promise.all(tables.value.map((t) => ai.describeTable(t)))).filter(
    (d): d is TableDescription => !!d
  )
  await proposeSql(ctx, props.tab, ask, descriptions, databaseStore.connectionInfo?.driver ?? 'sql')
}
function onKeydown(e: KeyboardEvent): void {
  if (e.isComposing) return
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    void send()
  }
}
</script>

<template>
  <div
    data-test="ask-line"
    class="flex h-8 flex-none items-center gap-2 border-b theme-border px-3 text-[11px] theme-bg-secondary"
  >
    <Loader2 v-if="tab.asking" class="h-3 w-3 flex-none animate-spin theme-accent" />
    <input
      v-model="text"
      data-test="ask-input"
      type="text"
      :placeholder="connected ? 'Ask the data…' : 'No database connection'"
      :disabled="!connected || tab.asking"
      aria-label="Ask the data"
      class="input-bare h-6 min-w-0 flex-1 bg-transparent text-[12px] theme-text-primary placeholder:theme-text-muted disabled:opacity-50"
      @keydown="onKeydown"
    />
    <span v-if="!connected" class="flex-none theme-text-muted">No database connection</span>
    <span v-if="tables.length" class="flex flex-none items-center gap-1">
      <span class="text-[10px] uppercase tracking-[.06em] theme-text-muted">Schema</span>
      <span
        v-for="t in tables"
        :key="t"
        data-test="ask-table"
        class="inline-flex h-5 items-center gap-1 rounded-full border theme-border px-2 font-mono theme-text-secondary"
        >{{ t
        }}<button
          v-if="!named.includes(t)"
          type="button"
          class="theme-text-muted hover:theme-text-primary"
          :aria-label="`Remove ${t}`"
          @click="removeTable(t)"
        >
          ×
        </button></span
      >
    </span>
    <button
      v-if="addable.length"
      ref="addButton"
      data-test="ask-add"
      type="button"
      class="flex h-5 flex-none items-center gap-0.5 rounded px-1.5 theme-text-muted hover:theme-text-primary"
      title="Add a table to the ask"
      @click="addOpen = true"
    >
      <Plus class="h-3 w-3" /> add
    </button>
    <button
      v-if="earlier"
      ref="earlierButton"
      data-test="ask-earlier"
      type="button"
      class="flex h-5 flex-none items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-text-primary"
      title="Earlier asks on this query"
      @click="earlierOpen = true"
    >
      <History class="h-3 w-3" /> {{ earlier }} earlier
    </button>

    <BaseModal
      v-if="addOpen"
      :open="addOpen"
      title="Add a table"
      size="xs"
      :anchor-el="addButton"
      @close="addOpen = false"
    >
      <div class="max-h-72 overflow-auto p-1.5" role="menu">
        <button
          v-for="t in addable"
          :key="t"
          :data-test="`ask-add-${t}`"
          type="button"
          role="menuitem"
          class="block w-full truncate rounded-md px-2.5 py-1.5 text-left font-mono text-xs hover:theme-bg-hover"
          @click="addTable(t)"
        >
          {{ t }}
        </button>
      </div>
    </BaseModal>
    <BaseModal
      v-if="earlierOpen"
      :open="earlierOpen"
      title="Earlier asks"
      size="sm"
      :anchor-el="earlierButton"
      @close="earlierOpen = false"
    >
      <div class="max-h-80 overflow-auto p-1.5" role="menu">
        <button
          v-for="(p, i) in tab.proposals"
          :key="p.at + i"
          :data-test="`ask-earlier-${i}`"
          type="button"
          role="menuitemradio"
          :aria-checked="tab.shown === i"
          class="flex w-full items-start gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
          @click="showEarlier(i)"
        >
          <Check
            class="mt-0.5 h-3.5 w-3.5 flex-none"
            :class="tab.shown === i ? 'theme-accent' : 'opacity-0'"
          />
          <span class="min-w-0 flex-1">
            <span class="block truncate theme-text-primary">{{ p.ask }}</span>
            <span class="block truncate text-[11px] theme-text-muted">{{ p.explanation }}</span>
          </span>
        </button>
      </div>
    </BaseModal>
  </div>
</template>

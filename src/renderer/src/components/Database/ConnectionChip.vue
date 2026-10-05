<script setup lang="ts">
import { ref, computed } from 'vue'
import { ChevronDown, Check } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useSettingsStore } from '../../stores/settingsStore'
import BaseModal from '../UI/BaseModal.vue'
import type { AvailableConnection } from '@shared/types'

// The connection the drawer talks to: `deployer mysql ▾`. The menu lists the project's Laravel
// connections; discovered ones (containers) only with the feature flag, under a rule.
const databaseStore = useDatabaseStore()
const settingsStore = useSettingsStore()
const open = ref(false)
const button = ref<HTMLElement | null>(null)

// The stock config lists every driver against the same DB_DATABASE: the default, plus any
// connection on another database (or the same driver), is what the project actually uses
const laravel = computed(() => {
  const all = databaseStore.availableConnections.filter((c) => c.isLaravelConnection)
  const def = all.find((c) => c.name === databaseStore.defaultConnectionName)
  if (!def) return all
  return all.filter(
    (c) => c.name === def.name || c.database !== def.database || c.driver === def.driver
  )
})
const discovered = computed(() =>
  settingsStore.settings.featureFlags?.databaseConnectionSwitcher
    ? databaseStore.availableConnections.filter((c) => !c.isLaravelConnection)
    : []
)
const currentName = computed(
  () => databaseStore.selectedConnection?.name ?? databaseStore.defaultConnectionName
)
const canSwitch = computed(() => laravel.value.length + discovered.value.length > 1)
// A sqlite database is a path; the chip shows its file name and keeps the path on hover
const databaseName = computed(() => {
  const db = databaseStore.connectionInfo?.database
  if (!db) return '…'
  return db.includes('/') ? (db.split('/').pop() ?? db) : db
})

function pick(conn: AvailableConnection) {
  open.value = false
  if (conn.name === currentName.value) return
  void databaseStore.switchConnection(
    conn.name === databaseStore.defaultConnectionName ? null : conn
  )
}
</script>

<template>
  <button
    ref="button"
    data-test="connection-chip"
    type="button"
    class="flex h-[22px] items-center gap-1.5 rounded border theme-border px-2 font-mono text-[11px] theme-bg-primary theme-text-secondary"
    :class="canSwitch ? 'hover:theme-text-primary' : 'cursor-default'"
    :disabled="!canSwitch"
    :aria-expanded="open"
    :title="databaseStore.connectionInfo?.database"
    @click="open = canSwitch"
  >
    <span class="theme-text-primary">{{ databaseName }}</span>
    <span class="theme-text-muted">{{ databaseStore.connectionInfo?.driver ?? '' }}</span>
    <ChevronDown v-if="canSwitch" class="h-3 w-3 theme-text-muted" />
  </button>
  <BaseModal
    v-if="open"
    :open="open"
    title="Connection"
    size="xs"
    :anchor-el="button"
    initial-focus="[aria-checked=true]"
    @close="open = false"
  >
    <div class="max-h-72 overflow-y-auto p-1.5" role="menu">
      <button
        v-for="c in laravel"
        :key="c.name"
        :data-test="`connection-${c.name}`"
        type="button"
        role="menuitemradio"
        :aria-checked="c.name === currentName"
        class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
        @click="pick(c)"
      >
        <Check
          class="h-3.5 w-3.5 flex-none"
          :class="c.name === currentName ? 'theme-accent' : 'opacity-0'"
        />
        <span class="font-mono theme-text-primary">{{ c.database || c.name }}</span>
        <span class="ml-auto theme-text-muted">{{ c.driver }}</span>
      </button>
      <template v-if="discovered.length">
        <div class="my-1 border-t theme-border" />
        <div class="px-2.5 pb-1 pt-1 text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Discovered
        </div>
        <button
          v-for="c in discovered"
          :key="c.name"
          :data-test="`connection-${c.name}`"
          type="button"
          role="menuitemradio"
          :aria-checked="c.name === currentName"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
          @click="pick(c)"
        >
          <Check
            class="h-3.5 w-3.5 flex-none"
            :class="c.name === currentName ? 'theme-accent' : 'opacity-0'"
          />
          <span class="font-mono theme-text-primary">{{ c.database || c.name }}</span>
          <span class="ml-auto theme-text-muted">{{ c.driver }}</span>
        </button>
      </template>
    </div>
  </BaseModal>
</template>

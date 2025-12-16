<script setup lang="ts">
import { ref, computed } from 'vue'
import { Search, Table2, RefreshCw, Activity } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import ActivityTimeline from './ActivityTimeline.vue'

const databaseStore = useDatabaseStore()
const searchQuery = ref('')
const activeTab = ref<'tables' | 'activity'>('tables')

const filteredTables = computed(() => {
  if (!searchQuery.value.trim()) {
    return databaseStore.tables
  }
  const query = searchQuery.value.toLowerCase()
  return databaseStore.tables.filter((table) => table.name.toLowerCase().includes(query))
})

function selectTable(tableName: string) {
  databaseStore.selectTable(tableName)
}
</script>

<template>
  <div class="flex flex-col h-full overflow-hidden theme-bg-secondary">
    <!-- Tab switcher -->
    <div class="flex border-b theme-border flex-shrink-0">
      <button
        class="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] transition-colors"
        :class="[
          activeTab === 'tables'
            ? 'theme-accent-bg font-medium'
            : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
        ]"
        :style="activeTab === 'tables' ? { color: 'var(--accent-text)' } : {}"
        @click="activeTab = 'tables'"
      >
        <Table2 class="w-3.5 h-3.5" />
        Tables
      </button>
      <button
        class="flex-1 flex items-center justify-center gap-1.5 px-2 py-2 text-[11px] transition-colors"
        :class="[
          activeTab === 'activity'
            ? 'theme-accent-bg font-medium'
            : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
        ]"
        :style="activeTab === 'activity' ? { color: 'var(--accent-text)' } : {}"
        @click="activeTab = 'activity'"
      >
        <Activity class="w-3.5 h-3.5" />
        Activity
      </button>
    </div>

    <!-- Tables Tab Content -->
    <template v-if="activeTab === 'tables'">
      <!-- Search -->
      <div class="p-2 border-b theme-border flex-shrink-0">
        <div class="relative">
          <Search class="w-3.5 h-3.5 absolute left-2 top-1/2 -translate-y-1/2 theme-text-muted" />
          <input
            v-model="searchQuery"
            type="text"
            placeholder="Filter tables..."
            class="w-full pl-7 pr-2 py-1.5 text-xs theme-bg-primary theme-text-primary rounded border theme-border focus:outline-none focus:ring-1 focus:ring-blue-500/50"
          />
        </div>
      </div>

      <!-- Loading state -->
      <div
        v-if="databaseStore.isLoadingTables"
        class="flex-1 flex items-center justify-center theme-text-muted"
      >
        <RefreshCw class="w-4 h-4 animate-spin" />
      </div>

      <!-- Empty state -->
      <div
        v-else-if="filteredTables.length === 0"
        class="flex-1 flex items-center justify-center p-4 text-center"
      >
        <span class="text-xs theme-text-muted">
          {{ searchQuery ? 'No tables match your search' : 'No tables found' }}
        </span>
      </div>

      <!-- Table list -->
      <div v-else class="flex-1 overflow-y-auto">
        <button
          v-for="table in filteredTables"
          :key="table.name"
          class="w-full flex items-center gap-2 px-3 py-1.5 text-left transition-colors"
          :class="[
            databaseStore.selectedTable === table.name
              ? 'theme-accent-bg'
              : 'hover:theme-bg-hover'
          ]"
          :style="databaseStore.selectedTable === table.name ? { color: 'var(--accent-text)' } : {}"
          @click="selectTable(table.name)"
        >
          <Table2 class="w-3.5 h-3.5 flex-shrink-0" :class="[
            databaseStore.selectedTable === table.name ? '' : 'theme-text-muted'
          ]" />
          <span class="text-xs truncate" :class="[
            databaseStore.selectedTable === table.name ? 'font-medium' : 'theme-text-primary'
          ]">
            {{ table.name }}
          </span>
          <span
            v-if="table.rowCount !== undefined"
            class="ml-auto text-[10px] opacity-60"
          >
            {{ table.rowCount }}
          </span>
        </button>
      </div>
    </template>

    <!-- Activity Tab Content -->
    <ActivityTimeline v-else class="flex-1" />
  </div>
</template>

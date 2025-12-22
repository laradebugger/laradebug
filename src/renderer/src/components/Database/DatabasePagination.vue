<script setup lang="ts">
import { ref, watch } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'

const databaseStore = useDatabaseStore()

// Local state for inputs
const localOffset = ref(databaseStore.offset)
const localLimit = ref(databaseStore.perPage)

// Sync local values with store
watch(
  () => databaseStore.offset,
  (val) => {
    localOffset.value = val
  }
)
watch(
  () => databaseStore.perPage,
  (val) => {
    localLimit.value = val
  }
)

function handleOffsetChange() {
  const val = parseInt(String(localOffset.value), 10)
  if (!isNaN(val) && val >= 0) {
    databaseStore.setOffset(val)
  }
}

function handleLimitChange() {
  const val = parseInt(String(localLimit.value), 10)
  if (!isNaN(val) && val > 0) {
    databaseStore.setLimit(val)
  }
}
</script>

<template>
  <div
    class="flex items-center justify-between px-3 py-2 border-t theme-border theme-bg-primary flex-shrink-0"
  >
    <!-- Row info -->
    <div class="text-[10px] theme-text-muted">
      {{ databaseStore.totalRows.toLocaleString() }} rows
    </div>

    <!-- Offset/Limit controls -->
    <div class="flex items-center gap-3">
      <!-- Offset -->
      <div class="flex items-center gap-1.5">
        <label class="text-[10px] theme-text-muted">Offset</label>
        <input
          v-model.number="localOffset"
          type="number"
          min="0"
          class="w-16 px-1.5 py-0.5 text-[11px] theme-bg-secondary theme-text-primary rounded border theme-border focus:outline-none focus:ring-1 focus:ring-purple-500/50 appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          @change="handleOffsetChange"
          @keydown.enter="handleOffsetChange"
        />
      </div>

      <!-- Limit -->
      <div class="flex items-center gap-1.5">
        <label class="text-[10px] theme-text-muted">Limit</label>
        <input
          v-model.number="localLimit"
          type="number"
          min="1"
          max="1000"
          class="w-16 px-1.5 py-0.5 text-[11px] theme-bg-secondary theme-text-primary rounded border theme-border focus:outline-none focus:ring-1 focus:ring-purple-500/50 appearance-none [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          @change="handleLimitChange"
          @keydown.enter="handleLimitChange"
        />
      </div>

      <!-- Prev/Next buttons -->
      <div class="flex items-center gap-0.5">
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          :disabled="!databaseStore.hasPrevPage"
          title="Previous page"
          @click="databaseStore.prevPage()"
        >
          <ChevronLeft class="w-4 h-4" />
        </button>
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          :disabled="!databaseStore.hasNextPage"
          title="Next page"
          @click="databaseStore.nextPage()"
        >
          <ChevronRight class="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
</template>

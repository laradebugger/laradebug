<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft, ChevronRight } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'

const databaseStore = useDatabaseStore()

// Generate page numbers to display
const displayedPages = computed(() => {
  const total = databaseStore.totalPages
  const current = databaseStore.currentPage
  const pages: (number | string)[] = []

  if (total <= 7) {
    // Show all pages if 7 or fewer
    for (let i = 1; i <= total; i++) {
      pages.push(i)
    }
  } else {
    // Always show first page
    pages.push(1)

    if (current > 3) {
      pages.push('...')
    }

    // Show pages around current
    const start = Math.max(2, current - 1)
    const end = Math.min(total - 1, current + 1)

    for (let i = start; i <= end; i++) {
      pages.push(i)
    }

    if (current < total - 2) {
      pages.push('...')
    }

    // Always show last page
    pages.push(total)
  }

  return pages
})

const startRow = computed(
  () => (databaseStore.currentPage - 1) * databaseStore.perPage + 1
)
const endRow = computed(() =>
  Math.min(databaseStore.currentPage * databaseStore.perPage, databaseStore.totalRows)
)
</script>

<template>
  <div
    class="flex items-center justify-between px-3 py-2 border-t theme-border theme-bg-primary flex-shrink-0"
  >
    <!-- Row info -->
    <div class="text-[10px] theme-text-muted">
      Showing {{ startRow.toLocaleString() }}-{{ endRow.toLocaleString() }} of
      {{ databaseStore.totalRows.toLocaleString() }}
    </div>

    <!-- Pagination controls -->
    <div class="flex items-center gap-1">
      <!-- Previous button -->
      <button
        class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        :disabled="!databaseStore.hasPrevPage"
        @click="databaseStore.prevPage()"
      >
        <ChevronLeft class="w-4 h-4" />
      </button>

      <!-- Page numbers -->
      <template v-for="(page, index) in displayedPages" :key="index">
        <span v-if="page === '...'" class="px-1 text-xs theme-text-muted">...</span>
        <button
          v-else
          class="min-w-[24px] h-6 px-1.5 flex items-center justify-center rounded text-xs transition-colors"
          :class="[
            page === databaseStore.currentPage
              ? 'theme-accent-bg font-medium'
              : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
          ]"
          :style="page === databaseStore.currentPage ? { color: 'var(--accent-text)' } : {}"
          @click="databaseStore.setPage(page as number)"
        >
          {{ page }}
        </button>
      </template>

      <!-- Next button -->
      <button
        class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
        :disabled="!databaseStore.hasNextPage"
        @click="databaseStore.nextPage()"
      >
        <ChevronRight class="w-4 h-4" />
      </button>
    </div>
  </div>
</template>

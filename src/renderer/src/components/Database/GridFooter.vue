<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronDown, Check, Download } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import BaseModal from '../UI/BaseModal.vue'

// The table tab's footer: what the page shows of the matches, the pager, the page size
const databaseStore = useDatabaseStore()
const SIZES = [25, 50, 100, 250]
const sizeOpen = ref(false)
const sizeButton = ref<HTMLElement | null>(null)
const n = (v: number) => v.toLocaleString('en-US')
const from = computed(() => (databaseStore.totalRows === 0 ? 0 : databaseStore.offset + 1))
const to = computed(() =>
  Math.min(databaseStore.offset + databaseStore.perPage, databaseStore.totalRows)
)
// Plan 2 brings the unfiltered count; until then both numbers are the matches
const range = computed(() =>
  databaseStore.filters.length
    ? `${n(databaseStore.totalRows)} of ${n(databaseStore.totalRows)} match · ${n(from.value)}–${n(to.value)}`
    : `${n(databaseStore.totalRows)} rows · ${n(from.value)}–${n(to.value)}`
)
function pick(size: number) {
  sizeOpen.value = false
  databaseStore.setLimit(size)
}
// The page number is typed into; a number past the end lands on the last page
const pageInput = ref(String(databaseStore.currentPage))
watch(
  () => databaseStore.currentPage,
  (p) => (pageInput.value = String(p))
)
function goToTypedPage() {
  const n = parseInt(pageInput.value, 10)
  if (Number.isNaN(n)) {
    pageInput.value = String(databaseStore.currentPage)
    return
  }
  const page = Math.min(Math.max(1, n), Math.max(1, databaseStore.totalPages))
  pageInput.value = String(page)
  databaseStore.setPage(page)
}
</script>

<template>
  <div
    class="flex h-7 flex-none items-center gap-3 border-t theme-border px-3 text-[11px] theme-bg-secondary theme-text-muted"
  >
    <span data-test="range">{{ range }}</span>
    <span class="flex items-center gap-1 font-mono">
      <button
        data-test="prev-page"
        type="button"
        class="grid h-5 w-5 place-items-center rounded hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="!databaseStore.hasPrevPage"
        @click="databaseStore.prevPage()"
      >
        <ChevronLeft class="h-3.5 w-3.5" />
      </button>
      <input
        v-model="pageInput"
        data-test="page-input"
        type="number"
        min="1"
        :max="Math.max(1, databaseStore.totalPages)"
        aria-label="Page"
        class="input-bare w-10 rounded px-1 text-center theme-text-primary [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
        @keydown.enter.prevent="goToTypedPage"
        @change="goToTypedPage"
      />
      <span>/ {{ n(Math.max(1, databaseStore.totalPages)) }}</span>
      <button
        data-test="next-page"
        type="button"
        class="grid h-5 w-5 place-items-center rounded hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="!databaseStore.hasNextPage"
        @click="databaseStore.nextPage()"
      >
        <ChevronRight class="h-3.5 w-3.5" />
      </button>
    </span>
    <span class="ml-auto flex items-center gap-2">
      <button
        ref="sizeButton"
        data-test="per-page"
        type="button"
        class="flex items-center gap-1 rounded px-1.5 hover:theme-bg-hover hover:theme-text-primary"
        :aria-expanded="sizeOpen"
        @click="sizeOpen = true"
      >
        {{ databaseStore.perPage }} per page <ChevronDown class="h-3 w-3" />
      </button>
      <button
        data-test="export-csv"
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 hover:theme-bg-hover hover:theme-text-primary disabled:opacity-50"
        :disabled="databaseStore.exporting || databaseStore.totalRows === 0"
        title="Every matching row, up to 10,000, to a CSV file"
        @click="databaseStore.exportCsv()"
      >
        <Download class="h-3 w-3" />
        {{ databaseStore.exporting ? 'Exporting…' : 'Export CSV' }}
      </button>
    </span>
    <BaseModal
      v-if="sizeOpen"
      :open="sizeOpen"
      title="Rows per page"
      size="xs"
      :anchor-el="sizeButton"
      initial-focus="[aria-checked=true]"
      @close="sizeOpen = false"
    >
      <div class="p-1.5" role="menu">
        <button
          v-for="s in SIZES"
          :key="s"
          :data-test="`per-page-${s}`"
          type="button"
          role="menuitemradio"
          :aria-checked="s === databaseStore.perPage"
          class="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
          @click="pick(s)"
        >
          <Check
            class="h-3.5 w-3.5"
            :class="s === databaseStore.perPage ? 'theme-accent' : 'opacity-0'"
          />
          {{ s }}
        </button>
      </div>
    </BaseModal>
  </div>
</template>

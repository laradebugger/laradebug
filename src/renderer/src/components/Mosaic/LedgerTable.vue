<script setup lang="ts">
import { cellKind, cellText, type Row } from '../../utils/rowTable'

// A list of rows inside an opened ledger row: a compact table that scrolls in its own box.
// Filtering, picking columns and saving to a file stay in the detail dialog's Table tab.
defineProps<{ rows: Row[]; columns: string[] }>()
</script>

<template>
  <div
    data-test="ledger-table"
    class="mt-1 max-h-[280px] overflow-auto rounded border theme-border theme-bg-primary"
  >
    <table class="w-full border-collapse text-[11px] tabular-nums">
      <thead class="sticky top-0 z-[1] theme-bg-secondary">
        <tr>
          <th
            class="w-8 border-b theme-border px-2 py-1 text-right font-sans font-medium theme-text-muted"
          >
            #
          </th>
          <th
            v-for="c in columns"
            :key="c"
            class="whitespace-nowrap border-b theme-border px-2 py-1 text-left font-sans font-medium theme-text-muted"
          >
            {{ c }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, i) in rows" :key="i">
          <td class="border-b theme-border px-2 py-1 text-right theme-text-muted">{{ i + 1 }}</td>
          <td
            v-for="c in columns"
            :key="c"
            :title="cellText(row[c])"
            class="max-w-[260px] truncate whitespace-nowrap border-b theme-border px-2 py-1"
            :class="{
              'theme-hl-number': cellKind(row[c]) === 'number',
              'theme-hl-string': cellKind(row[c]) === 'string',
              'italic theme-text-muted': cellKind(row[c]) === 'null',
              'theme-text-primary': cellKind(row[c]) === 'other'
            }"
          >
            {{ cellText(row[c]) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

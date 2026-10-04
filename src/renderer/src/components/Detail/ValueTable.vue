<script setup lang="ts">
import { computed } from 'vue'
import type { ValueNode } from '@shared/types'
import { toRows } from '../../utils/valueTree'
import QueryTable from '../Editor/QueryTable.vue'

// A list of rows (models, or arrays/objects with the same keys) as a table
const props = defineProps<{ node: ValueNode }>()
const rows = computed(() => toRows(props.node))

async function copy(format: 'csv' | 'json'): Promise<void> {
  const text =
    format === 'json'
      ? JSON.stringify(rows.value, null, 2)
      : [
          Object.keys(rows.value[0] ?? {}).join(','),
          ...rows.value.map((r) =>
            Object.values(r)
              .map((v) => JSON.stringify(v ?? ''))
              .join(',')
          )
        ].join('\n')
  await navigator.clipboard.writeText(text)
}
</script>

<template>
  <QueryTable :data="rows" @copy="copy" />
</template>

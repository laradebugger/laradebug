<script setup lang="ts">
import type { ValueNode } from '@shared/types'

// Replaced by the full model view in the next task
defineProps<{ node: Extract<ValueNode, { t: 'model' }> }>()
</script>

<template>
  <div class="p-3 font-mono text-xs theme-text-primary">{{ node.class }}</div>
</template>

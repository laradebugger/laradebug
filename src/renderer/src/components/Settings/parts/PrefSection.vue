<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <div class="pb-1 pt-3.5 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted">
    {{ title }}
  </div>
</template>

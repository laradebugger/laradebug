<script setup lang="ts">
import { useModalStack } from '../../composables/useModalStack'
import DetailModal from './DetailModal.vue'
import EventSearchModal from './EventSearchModal.vue'

// Each entry renders its own BaseModal; the overlay registry stacks them
const { modalStack } = useModalStack()
</script>

<template>
  <template v-for="modal in modalStack" :key="modal.id">
    <DetailModal v-if="modal.type === 'detail'" :modal="modal" />
    <EventSearchModal v-else-if="modal.type === 'search'" :modal="modal" />
  </template>
</template>

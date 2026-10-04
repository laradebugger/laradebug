<script setup lang="ts">
import { useModalStack } from '../../composables/useModalStack'
import DetailModal from './DetailModal.vue'

// Each entry renders its own BaseModal; the overlay registry stacks them
const { modalStack } = useModalStack()
</script>

<template>
  <DetailModal v-for="modal in modalStack" :key="modal.id" :modal="modal" />
</template>

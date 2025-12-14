<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useModalStack } from '../../composables/useModalStack'
import DetailModal from './DetailModal.vue'
import EventSearchModal from './EventSearchModal.vue'

const { modalStack, hasModals, getBackdropOpacity, closeTopModal } = useModalStack()

function handleKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && hasModals.value) {
    e.preventDefault()
    closeTopModal()
  }
}

function handleBackdropClick() {
  closeTopModal()
}

onMounted(() => {
  document.addEventListener('keydown', handleKeyDown)
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeyDown)
})

// Prevent body scroll when modals are open
watch(hasModals, (has) => {
  if (has) {
    document.body.style.overflow = 'hidden'
  } else {
    document.body.style.overflow = ''
  }
})
</script>

<template>
  <Teleport to="body">
    <!-- Backdrop -->
    <Transition name="backdrop">
      <div
        v-if="hasModals"
        class="fixed inset-0 z-40 bg-black backdrop-blur-sm transition-opacity duration-200"
        :style="{ opacity: getBackdropOpacity() }"
        @click="handleBackdropClick"
      />
    </Transition>

    <!-- Modal Stack -->
    <TransitionGroup name="modal-stack">
      <template v-for="modal in modalStack" :key="modal.id">
        <DetailModal
          v-if="modal.type === 'detail'"
          :modal="modal"
        />
        <EventSearchModal
          v-else-if="modal.type === 'search'"
          :modal="modal"
        />
      </template>
    </TransitionGroup>
  </Teleport>
</template>

<style scoped>
.backdrop-enter-active,
.backdrop-leave-active {
  transition: opacity 0.2s ease;
}

.backdrop-enter-from,
.backdrop-leave-to {
  opacity: 0 !important;
}

.modal-stack-enter-active {
  transition: all 0.2s ease-out;
}

.modal-stack-leave-active {
  transition: all 0.15s ease-in;
}

.modal-stack-enter-from {
  opacity: 0;
  transform: scale(0.95);
}

.modal-stack-leave-to {
  opacity: 0;
  transform: scale(0.95);
}
</style>

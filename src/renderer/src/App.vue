<script setup lang="ts">
import { ref, onMounted } from 'vue'
import MainLayout from './components/Layout/MainLayout.vue'
import ModalContainer from './components/UI/ModalContainer.vue'
import UpdateModal from './components/Settings/UpdateModal.vue'

const isLoading = ref(true)

onMounted(() => {
  // App initialization
  isLoading.value = false
})
</script>

<template>
  <div v-if="isLoading" class="loading">
    <div class="loading-spinner"></div>
  </div>
  <template v-else>
    <MainLayout />
    <ModalContainer />
    <UpdateModal />
  </template>
</template>

<style scoped>
.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100vh;
  background: var(--bg-primary);
}

.loading-spinner {
  width: 40px;
  height: 40px;
  border: 3px solid var(--border-color);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>

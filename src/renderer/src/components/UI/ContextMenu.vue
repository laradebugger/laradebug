<script setup lang="ts">
import { ref, onMounted, onUnmounted, watch } from 'vue'

export interface ContextMenuItem {
  label: string
  icon?: any
  action: () => void
  separator?: boolean
  danger?: boolean
}

const props = defineProps<{
  show: boolean
  x: number
  y: number
  items: ContextMenuItem[]
}>()

const emit = defineEmits<{
  close: []
}>()

const menuRef = ref<HTMLDivElement | null>(null)

function handleClick(item: ContextMenuItem) {
  item.action()
  emit('close')
}

function handleClickOutside(event: MouseEvent) {
  if (menuRef.value && !menuRef.value.contains(event.target as Node)) {
    emit('close')
  }
}

function handleEscape(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    emit('close')
  }
}

watch(
  () => props.show,
  (show) => {
    if (show) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    } else {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }
)

onUnmounted(() => {
  document.removeEventListener('mousedown', handleClickOutside)
  document.removeEventListener('keydown', handleEscape)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="show"
      ref="menuRef"
      class="fixed z-[9999] min-w-[160px] py-1 rounded-lg shadow-xl theme-bg-primary border theme-border"
      :style="{ left: `${x}px`, top: `${y}px` }"
    >
      <template v-for="(item, index) in items" :key="index">
        <div v-if="item.separator" class="my-1 border-t theme-border" />
        <button
          v-else
          class="w-full px-3 py-1.5 text-left text-[12px] flex items-center gap-2 transition-colors"
          :class="[
            item.danger
              ? 'text-red-400 hover:bg-red-500/20'
              : 'theme-text-primary hover:theme-bg-hover'
          ]"
          @click="handleClick(item)"
        >
          <component v-if="item.icon" :is="item.icon" class="w-3.5 h-3.5" />
          {{ item.label }}
        </button>
      </template>
    </div>
  </Teleport>
</template>

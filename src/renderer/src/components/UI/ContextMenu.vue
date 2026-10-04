<script setup lang="ts">
import { ref, computed, onUnmounted, watch } from 'vue'
import { useOverlays, OVERLAY_Z_BASE } from '../../composables/useOverlays'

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
const overlays = useOverlays()
const id = `menu-${Math.random().toString(36).slice(2, 10)}`
let unregister: (() => void) | null = null
const zIndex = computed(() => OVERLAY_Z_BASE + Math.max(overlays.indexOf(id), 0) * 10)

function handleClick(item: ContextMenuItem) {
  item.action()
  emit('close')
}

function handleClickOutside(event: MouseEvent) {
  if (menuRef.value && !menuRef.value.contains(event.target as Node)) {
    emit('close')
  }
}

// Escape comes through the overlay registry (kind 'menu': the app behind stays
// clickable, which the outside-click listener needs)
watch(
  () => props.show,
  (show) => {
    if (show) {
      document.addEventListener('mousedown', handleClickOutside)
      unregister = overlays.register({
        id,
        kind: 'menu',
        closable: true,
        close: () => emit('close'),
        el: () => menuRef.value
      })
    } else {
      document.removeEventListener('mousedown', handleClickOutside)
      unregister?.()
      unregister = null
    }
  },
  { immediate: true }
)

onUnmounted(() => {
  document.removeEventListener('mousedown', handleClickOutside)
  unregister?.()
  unregister = null
})
</script>

<template>
  <Teleport to="#overlays">
    <div
      v-if="show"
      ref="menuRef"
      class="fixed min-w-[160px] py-1 rounded-lg shadow-xl theme-bg-secondary border theme-border"
      :style="{ left: `${x}px`, top: `${y}px`, zIndex }"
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

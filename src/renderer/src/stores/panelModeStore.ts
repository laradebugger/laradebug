import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

export type PanelMode = 'dynamic' | 'static'

export const usePanelModeStore = defineStore('panelMode', () => {
  const mode = ref<PanelMode>('dynamic')

  const isDynamic = computed(() => mode.value === 'dynamic')
  const isStatic = computed(() => mode.value === 'static')

  function setMode(newMode: PanelMode) {
    mode.value = newMode
  }

  function toggleMode() {
    mode.value = mode.value === 'dynamic' ? 'static' : 'dynamic'
  }

  return {
    mode,
    isDynamic,
    isStatic,
    setMode,
    toggleMode
  }
})

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ShieldAlert } from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import { useBreakGlassStore, formatLeft } from '../../stores/breakGlassStore'
import BreakGlassLogModal from './BreakGlassLogModal.vue'

// The red line across the window while the active project is in break glass
const projectStore = useProjectStore()
const store = useBreakGlassStore()
onMounted(() => void store.ensureListeners())

const project = computed(() => projectStore.activeProject)
const left = computed(() => (project.value ? store.left(project.value.path) : 0))
const logOpen = ref(false)
</script>

<template>
  <div
    v-if="project && left > 0"
    data-test="bg-bar"
    role="alert"
    class="flex h-7 flex-none items-center gap-3 border-b theme-err-line theme-err-soft px-3 text-[11px] font-semibold theme-err"
  >
    <ShieldAlert class="h-3.5 w-3.5 flex-none" />
    <span class="tracking-[.08em]">BREAK GLASS</span>
    <span class="opacity-90">{{ project.name }}</span>
    <span class="font-mono">{{ formatLeft(left) }} left</span>
    <span class="ml-auto flex items-center gap-1">
      <button
        data-test="bg-extend"
        type="button"
        data-tone="inherit"
        class="btn-link rounded px-2 py-0.5"
        @click="store.extend(project.path)"
      >
        +15 min
      </button>
      <button
        data-test="bg-log"
        type="button"
        data-tone="inherit"
        class="btn-link rounded px-2 py-0.5"
        @click="logOpen = true"
      >
        Log
      </button>
      <button
        data-test="bg-end"
        type="button"
        data-tone="inherit"
        class="btn-link rounded border theme-err-line px-2 py-0.5"
        @click="store.end(project.path)"
      >
        End now
      </button>
    </span>
  </div>
  <BreakGlassLogModal
    v-if="logOpen && project"
    :open="logOpen"
    :project-path="project.path"
    @close="logOpen = false"
  />
</template>

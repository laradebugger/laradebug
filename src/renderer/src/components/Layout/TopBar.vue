<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { PanelLeft, PanelsLeftBottom, Settings } from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import { useUIStore } from '../../stores/uiStore'
import { useExecutionTarget } from '../../composables/useExecutionTarget'
import LogoMark from '../UI/LogoMark.vue'
import ProjectMenu from './ProjectMenu.vue'
import ServiceStatusIndicators from './ServiceStatusIndicators.vue'

// The one row above everything: the project and where it runs, Auto Layout, the services, Preferences
const props = defineProps<{ fullscreen: boolean }>()
const emit = defineEmits<{
  autoLayout: []
  preferences: []
  manageRemotes: []
  refreshStatus: []
}>()

const projectStore = useProjectStore()
const uiStore = useUIStore()
const { sidebarCollapsed } = storeToRefs(uiStore)
const targets = useExecutionTarget()

const project = computed(() => projectStore.activeProject)
const menuOpen = ref(false)
const buttonRef = ref<HTMLElement | null>(null)

const BADGE: Record<string, string> = {
  local: 'text-emerald-400',
  production: 'text-red-400',
  staging: 'text-orange-400',
  testing: 'text-blue-400',
  development: 'text-emerald-400'
}
// A local project whose .env says production is flagged as such: the one cheap warning before a destructive run
const projectEnv = ref<string | null>(null)
watch(
  () => project.value?.path ?? null,
  async (path) => {
    projectEnv.value = null
    if (!path) return
    try {
      const result = await window.electronAPI.getProjectEnv(path)
      if (project.value?.path === path) projectEnv.value = result.env
    } catch {
      projectEnv.value = null
    }
  },
  { immediate: true }
)
const badge = computed(() => {
  const c = targets.activeSshConfig.value
  if (!c) {
    return projectEnv.value === 'production'
      ? { text: 'production', cls: BADGE.production }
      : { text: 'local', cls: BADGE.local }
  }
  return { text: c.label || c.host, cls: BADGE[c.environment ?? 'staging'] ?? BADGE.staging }
})
</script>

<template>
  <div
    class="drag-region flex h-[38px] flex-none items-center gap-2.5 border-b theme-border pr-3 theme-bg-secondary"
    :class="props.fullscreen ? 'pl-3' : 'pl-[76px]'"
  >
    <button
      v-if="sidebarCollapsed"
      data-test="expand-sidebar"
      type="button"
      class="no-drag grid h-[26px] w-[26px] place-items-center rounded-md theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
      title="Expand sidebar ⌘B"
      @click="uiStore.toggleSidebar()"
    >
      <PanelLeft class="h-3.5 w-3.5" />
    </button>
    <LogoMark :size="16" class="no-drag" />
    <button
      ref="buttonRef"
      data-test="project-button"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="menuOpen"
      class="no-drag flex h-[26px] items-center gap-2 rounded-md border theme-border pl-2.5 pr-2 text-xs font-medium theme-bg-primary theme-text-primary hover:theme-bg-hover"
      @click="menuOpen = true"
    >
      <template v-if="project">
        {{ project.name }}
        <span
          data-test="target-badge"
          class="flex items-center gap-1.5 text-[10px] uppercase tracking-[.06em]"
          :class="badge.cls"
        >
          <span class="h-1.5 w-1.5 rounded-full bg-current"></span>{{ badge.text }}
        </span>
      </template>
      <template v-else>Open a project</template>
      <span class="theme-text-muted">▾</span>
    </button>
    <span
      v-if="project"
      data-test="project-path"
      class="hidden min-w-0 truncate font-mono text-[11px] theme-text-muted min-[1100px]:inline"
      :title="project.path"
      >{{ project.path }}</span
    >
    <button
      v-if="project"
      data-test="auto-layout"
      type="button"
      class="no-drag mx-auto flex h-[26px] items-center gap-1.5 rounded-md px-2.5 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
      title="Auto Layout ⌘⇧A — the code takes 45 %, the mosaic goes back to its defaults"
      @click="emit('autoLayout')"
    >
      <PanelsLeftBottom class="h-3.5 w-3.5" />Auto Layout
    </button>
    <span v-else class="mx-auto"></span>
    <ServiceStatusIndicators
      :project-path="project?.path ?? null"
      class="no-drag"
      @refresh="emit('refreshStatus')"
    />
    <span class="h-4 w-px theme-border-bg"></span>
    <button
      data-test="preferences"
      type="button"
      class="no-drag grid h-[26px] w-[26px] place-items-center rounded-md theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
      title="Preferences ⌘,"
      @click="emit('preferences')"
    >
      <Settings class="h-3.5 w-3.5" />
    </button>
    <ProjectMenu
      :open="menuOpen"
      :anchor-el="buttonRef"
      @close="menuOpen = false"
      @manage-remotes="emit('manageRemotes')"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Settings2,
  Code,
  Sparkles,
  CircleDot,
  Briefcase,
  Server,
  Database,
  Search,
  Loader2
} from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import NoticeBar from '../UI/NoticeBar.vue'
import { useSettingsStore, type PreferencesPage } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useConfirm } from '../../composables/useConfirm'
import { PAGES } from './pages'
import type { UpdateStatus } from '../../../../preload/index'

// Preferences: pages in a sidebar, the app's and the open project's, each saved as it changes
const settingsStore = useSettingsStore()
const projectStore = useProjectStore()
const confirm = useConfirm()

const ICONS: Record<PreferencesPage, unknown> = {
  general: Settings2,
  editor: Code,
  assistant: Sparkles,
  capture: CircleDot,
  environment: Briefcase,
  remotes: Server,
  database: Database
}

const project = computed(() => projectStore.activeProject)
const visible = computed(() => PAGES.filter((p) => p.group === 'app' || !!project.value))
const appPages = computed(() => visible.value.filter((p) => p.group === 'app'))
const projectPages = computed(() => visible.value.filter((p) => p.group === 'project'))
// A project page asked for with no project open shows General
const current = computed(
  () => visible.value.find((p) => p.id === settingsStore.page) ?? visible.value[0]
)

const MODES: Record<string, string> = {
  local: 'local',
  sail: 'sail',
  'docker-compose': 'compose',
  docker: 'docker'
}
function chip(id: PreferencesPage): string | null {
  if (id === 'environment') return MODES[project.value?.docker?.executionMode ?? 'local'] ?? 'local'
  if (id === 'remotes') return String(project.value?.sshConfigs?.length ?? 0)
  return null
}

const pageRef = ref<{ reset?: () => Promise<void> } | null>(null)
async function reset(): Promise<void> {
  const ok = await confirm.ask({
    title: `Reset ${current.value.label}`,
    message: `Every setting on ${current.value.label} goes back to its default.`,
    confirmLabel: 'Reset',
    destructive: true
  })
  if (ok) await pageRef.value?.reset?.()
}

// The version and updates, at the foot of the sidebar
const version = ref('')
const update = ref<UpdateStatus>({ state: 'idle' })
let stopUpdates: (() => void) | null = null
onMounted(async () => {
  try {
    version.value = (await window.electronAPI.getAppInfo()).version
    update.value = await window.electronAPI.updateGetStatus()
  } catch {
    // no version line rather than no Preferences
  }
  stopUpdates = window.electronAPI.onUpdateStatus((s: UpdateStatus) => (update.value = s)) ?? null
})
onUnmounted(() => stopUpdates?.())
const updateText = computed(() => {
  switch (update.value.state) {
    case 'checking':
      return 'checking…'
    case 'not-available':
      return 'up to date'
    case 'available':
      return `${update.value.info?.version ?? 'update'} available`
    case 'downloading':
      return `downloading ${Math.round(update.value.progress?.percent ?? 0)}%`
    case 'downloaded':
      return 'ready to install'
    case 'error':
      return 'update failed'
    default:
      return ''
  }
})
async function updateAction(): Promise<void> {
  if (update.value.state === 'available') {
    await window.electronAPI.updateDownload().catch(() => {})
  } else if (update.value.state === 'downloaded') {
    window.electronAPI.updateInstall()
  } else {
    update.value = { state: 'checking' }
    try {
      update.value = await window.electronAPI.updateCheck()
    } catch (e) {
      update.value = { state: 'error', error: e instanceof Error ? e.message : String(e) }
    }
  }
}
const actionLabel = computed(() =>
  update.value.state === 'available'
    ? 'Download'
    : update.value.state === 'downloaded'
      ? 'Restart'
      : 'Check'
)

// Search is wired in a later step; the field is here
const query = ref('')
watch(
  () => settingsStore.showModal,
  (open) => {
    if (!open) query.value = ''
  }
)
</script>

<template>
  <BaseModal
    v-if="settingsStore.showModal"
    :open="settingsStore.showModal"
    title="Preferences"
    size="prefs"
    @close="settingsStore.closeModal()"
  >
    <template #header>
      <span class="truncate text-[11px] theme-text-muted">changes apply as you make them</span>
    </template>
    <div class="flex h-full min-h-0">
      <nav
        class="flex w-[200px] flex-none flex-col border-r theme-border theme-bg-primary"
        aria-label="Preferences pages"
      >
        <div class="px-2.5 pb-0.5 pt-2.5">
          <label
            class="flex h-[26px] items-center gap-1.5 rounded-[5px] border theme-border px-2 theme-bg-secondary"
          >
            <Search class="h-3 w-3 flex-none theme-text-muted" />
            <input
              v-model="query"
              data-test="pref-search"
              type="text"
              placeholder="Search settings"
              aria-label="Search settings"
              class="input-bare min-w-0 flex-1 bg-transparent text-xs theme-text-primary placeholder:theme-text-muted"
            />
            <kbd class="font-mono text-[10px] theme-text-muted">⌘F</kbd>
          </label>
        </div>
        <div
          class="px-3 pb-1 pt-3 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >
          App
        </div>
        <button
          v-for="p in appPages"
          :key="p.id"
          :data-test="`pref-nav-${p.id}`"
          type="button"
          :aria-current="current.id === p.id ? 'page' : undefined"
          class="flex h-[26px] items-center gap-2 px-3 text-left text-xs"
          :class="
            current.id === p.id
              ? 'pref-nav-on theme-bg-tertiary theme-text-primary'
              : 'theme-text-secondary hover:theme-text-primary'
          "
          @click="settingsStore.page = p.id"
        >
          <component :is="ICONS[p.id]" class="h-3.5 w-3.5 flex-none" />{{ p.label }}
        </button>
        <template v-if="project">
          <div
            data-test="pref-project-group"
            class="flex items-center gap-1.5 px-3 pb-1 pt-3 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
          >
            <span class="truncate">{{ project.name }}</span>
            <span class="flex-none normal-case tracking-normal opacity-70">this project</span>
          </div>
          <button
            v-for="p in projectPages"
            :key="p.id"
            :data-test="`pref-nav-${p.id}`"
            type="button"
            :aria-current="current.id === p.id ? 'page' : undefined"
            class="flex h-[26px] items-center gap-2 px-3 text-left text-xs"
            :class="
              current.id === p.id
                ? 'pref-nav-on theme-bg-tertiary theme-text-primary'
                : 'theme-text-secondary hover:theme-text-primary'
            "
            @click="settingsStore.page = p.id"
          >
            <component :is="ICONS[p.id]" class="h-3.5 w-3.5 flex-none" />{{ p.label }}
            <span
              v-if="chip(p.id)"
              class="ml-auto rounded px-1.5 font-mono text-[10px] theme-bg-tertiary theme-text-secondary"
              >{{ chip(p.id) }}</span
            >
          </button>
        </template>
        <div
          class="mt-auto flex items-center gap-2 border-t theme-border px-3 py-2.5 text-[11px] theme-text-muted"
        >
          <span data-test="pref-version" class="font-mono">v{{ version }}</span>
          <span
            data-test="pref-update"
            class="min-w-0 truncate"
            :class="
              update.state === 'not-available' || update.state === 'downloaded'
                ? 'text-success'
                : update.state === 'available'
                  ? 'text-warning'
                  : update.state === 'error'
                    ? 'text-error'
                    : ''
            "
            >{{ updateText }}</span
          >
          <button
            type="button"
            class="ml-auto flex flex-none items-center gap-1 theme-text-secondary hover:theme-text-primary disabled:opacity-50"
            :disabled="update.state === 'checking' || update.state === 'downloading'"
            @click="updateAction"
          >
            <Loader2 v-if="update.state === 'checking'" class="h-3 w-3 animate-spin" />{{
              actionLabel
            }}
          </button>
        </div>
      </nav>
      <section class="min-w-0 flex-1 overflow-auto px-5 pb-4 pt-1" :aria-label="current.label">
        <NoticeBar scope="preferences" />
        <component :is="current.component" ref="pageRef" :key="current.id" />
      </section>
    </div>
    <template #footer>
      <button
        v-if="current.resettable"
        data-test="pref-reset"
        type="button"
        class="mr-auto h-6 rounded-[5px] px-2.5 text-[11px] theme-text-muted hover:theme-text-primary"
        @click="reset"
      >
        Reset {{ current.label }} to defaults
      </button>
      <button
        data-test="pref-done"
        type="button"
        class="h-6 rounded-[5px] px-3 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="settingsStore.closeModal()"
      >
        Done
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.pref-nav-on {
  box-shadow: inset 2px 0 0 var(--accent-color);
}
</style>

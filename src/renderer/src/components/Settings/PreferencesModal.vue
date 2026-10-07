<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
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
import { searchSettings, type SettingsEntry } from './searchIndex'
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

const pageRef = ref<{
  reset?: () => Promise<void>
  editing?: () => boolean
  changed?: () => boolean
  back?: () => void
} | null>(null)

// A page with a form being filled in (Remote servers) is asked before anything takes it away
async function mayLeave(): Promise<boolean> {
  if (!pageRef.value?.changed?.()) return true
  return confirm.ask({
    title: 'Discard this server?',
    message: 'The server you are editing has not been saved.',
    confirmLabel: 'Discard',
    destructive: true
  })
}
async function close(): Promise<void> {
  if (await mayLeave()) settingsStore.closeModal()
}
// ⎋ in a form goes back to its list (after asking, when it changed) and keeps the dialog open
function interceptEscape(): boolean {
  if (!pageRef.value?.editing?.()) return false
  void mayLeave().then((ok) => ok && pageRef.value?.back?.())
  return true
}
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

// Search: the matching rows of the visible pages, grouped by page; a row opens its page and
// lights itself up for a moment
const query = ref('')
const searchEl = ref<HTMLInputElement | null>(null)
const contentEl = ref<HTMLElement | null>(null)
const searching = computed(() => query.value.trim() !== '')
// Rows behind a choice (a custom editor, Ollama, a container mode) are found only while shown
const searchContext = computed(() => ({
  externalEditor: settingsStore.settings.externalEditor,
  provider: settingsStore.settings.ai.provider,
  mode: projectStore.activeProject?.docker?.executionMode ?? 'local'
}))
const results = computed(() =>
  visible.value
    .map((page) => ({
      page,
      entries: searchSettings(query.value, searchContext.value).filter((e) => e.page === page.id)
    }))
    .filter((g) => g.entries.length > 0)
)
const navOn = (id: PreferencesPage) => !searching.value && current.value.id === id
async function showPage(id: PreferencesPage): Promise<boolean> {
  if (id !== current.value.id && !(await mayLeave())) return false
  query.value = ''
  settingsStore.page = id
  return true
}

let unlight: ReturnType<typeof setTimeout> | null = null
async function openResult(entry: SettingsEntry): Promise<void> {
  if (!(await showPage(entry.page))) return
  await nextTick()
  const row = contentEl.value?.querySelector<HTMLElement>(`[data-pref="${entry.key}"]`)
  if (!row) return
  row.classList.add('pref-highlight')
  row.scrollIntoView?.({ block: 'nearest' })
  if (unlight) clearTimeout(unlight)
  unlight = setTimeout(() => row.classList.remove('pref-highlight'), 1500)
}

// ⎋ in a filled field clears it and keeps the dialog open; the next ⎋ closes the dialog
function onSearchKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && query.value !== '') {
    e.preventDefault()
    query.value = ''
  }
}
// ⌘F focuses the field while the dialog is open
function onKeydown(e: KeyboardEvent): void {
  if (!settingsStore.showModal || !e.metaKey || e.key.toLowerCase() !== 'f') return
  e.preventDefault()
  searchEl.value?.focus()
  searchEl.value?.select()
}
onMounted(() => document.addEventListener('keydown', onKeydown))
onUnmounted(() => {
  document.removeEventListener('keydown', onKeydown)
  if (unlight) clearTimeout(unlight)
})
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
    :intercept-escape="interceptEscape"
    @close="close"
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
            class="flex h-[26px] items-center gap-1.5 rounded-[5px] border theme-edge focus-within:theme-edge-focus px-2 theme-bg-secondary"
          >
            <Search class="h-3 w-3 flex-none theme-text-muted" />
            <input
              ref="searchEl"
              v-model="query"
              data-test="pref-search"
              type="text"
              placeholder="Search settings"
              aria-label="Search settings"
              @keydown="onSearchKeydown"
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
          :aria-current="navOn(p.id) ? 'page' : undefined"
          class="flex h-[26px] items-center gap-2 px-3 text-left text-xs"
          :class="
            navOn(p.id)
              ? 'pref-nav-on theme-bg-tertiary theme-text-primary'
              : 'theme-text-secondary hover:theme-text-primary'
          "
          @click="showPage(p.id)"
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
            :aria-current="navOn(p.id) ? 'page' : undefined"
            class="flex h-[26px] items-center gap-2 px-3 text-left text-xs"
            :class="
              navOn(p.id)
                ? 'pref-nav-on theme-bg-tertiary theme-text-primary'
                : 'theme-text-secondary hover:theme-text-primary'
            "
            @click="showPage(p.id)"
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
      <section
        ref="contentEl"
        class="min-w-0 flex-1 overflow-auto px-5 pb-4 pt-1"
        :aria-label="searching ? 'Search results' : current.label"
      >
        <NoticeBar scope="preferences" />
        <template v-if="searching">
          <p v-if="results.length === 0" class="m-0 py-6 text-center text-xs theme-text-muted">
            No setting matches “{{ query.trim() }}”
          </p>
          <template v-for="g in results" :key="g.page.id">
            <div
              data-test="pref-result-group"
              class="pb-1 pt-3 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
            >
              {{ g.page.label }}
            </div>
            <button
              v-for="e in g.entries"
              :key="e.title"
              data-test="pref-result"
              type="button"
              class="block w-full rounded-[5px] px-2 py-1.5 text-left hover:theme-bg-hover"
              @click="openResult(e)"
            >
              <span class="block text-[12.5px] theme-text-primary">{{ e.title }}</span>
              <span class="block text-[11px] theme-text-muted">{{ e.description }}</span>
            </button>
          </template>
        </template>
        <component :is="current.component" v-else ref="pageRef" :key="current.id" />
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
        @click="close"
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

<style>
/* The row a search result opened, for a moment */
[data-pref].pref-highlight {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
  transition: background-color 0.3s;
}
</style>

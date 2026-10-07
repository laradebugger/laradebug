<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { Check, Globe, Monitor, Settings2, FolderOpen, GitBranch, Zap } from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useFileStore } from '../../stores/fileStore'
import { useExecutionTarget } from '../../composables/useExecutionTarget'
import { useConfirm } from '../../composables/useConfirm'
import BaseModal from '../UI/BaseModal.vue'
import EnvironmentBadge from '../UI/EnvironmentBadge.vue'
import PrefToggle from '../Settings/parts/PrefToggle.vue'
import ProjectSwitcher from './ProjectSwitcher.vue'
import ProjectPreview from './ProjectPreview.vue'
import { useProjectDetail } from '../../composables/useProjectDetail'
import BreakGlassModal from './BreakGlassModal.vue'
import BreakGlassLogModal from './BreakGlassLogModal.vue'
import { useBreakGlassStore } from '../../stores/breakGlassStore'

// Under the project button: your projects on the left, this project on the right
const props = defineProps<{ open: boolean; anchorEl: HTMLElement | null }>()
const emit = defineEmits<{ close: [] }>()

const projectStore = useProjectStore()
const settingsStore = useSettingsStore()
const fileStore = useFileStore()
const targets = useExecutionTarget()

const project = computed(() => projectStore.activeProject)
const remotes = computed(() => project.value?.sshConfigs ?? [])
const ENV_COLOR: Record<string, string> = {
  // ok and warn text on their own fill fails AA in light: those read in the primary text colour
  production: 'theme-err theme-err-soft',
  staging: 'theme-text-primary theme-warn-soft',
  testing: 'theme-info theme-info-soft',
  development: 'theme-text-primary theme-ok-soft'
}
const envClass = (env?: string) => ENV_COLOR[env ?? 'staging'] ?? ENV_COLOR.staging
const MODE_LABEL: Record<string, string> = {
  local: 'Local',
  sail: 'Sail',
  'docker-compose': 'Compose',
  docker: 'Docker'
}
const machine = computed(() => MODE_LABEL[project.value?.docker?.executionMode ?? 'local'])

const ROW =
  'flex h-7 w-full items-center gap-2 rounded px-2.5 text-left hover:theme-bg-hover hover:theme-text-primary'

// ↑↓ walk this column's rows; ↵ is the button's own click
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-row]')]
  const i = rows.indexOf(document.activeElement as HTMLElement)
  const next = rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

// ⌘1–9 open a project, only while the menu is open
// …and never while a confirm sits on top of it or an open is still deciding
const switcher = ref<InstanceType<typeof ProjectSwitcher> | null>(null)
const confirmQueue = useConfirm()
let opening = false
async function onShortcut(e: KeyboardEvent): Promise<void> {
  if (!props.open || !e.metaKey || e.shiftKey || e.altKey || !/^[1-9]$/.test(e.key)) return
  if (opening || confirmQueue.current.value || targets.pendingConfig.value) return
  const p = switcher.value?.rows[Number(e.key) - 1]
  if (!p) return
  e.preventDefault()
  opening = true
  try {
    await switcher.value?.open(p)
  } finally {
    opening = false
  }
}
watch(
  () => props.open,
  (open) => {
    window.removeEventListener('keydown', onShortcut)
    if (open) window.addEventListener('keydown', onShortcut)
  },
  { immediate: true }
)
onUnmounted(() => window.removeEventListener('keydown', onShortcut))

// Hovering (or ↑↓ onto) another project shows it read-only in place of this project's controls,
// after a short pause so a sweep across the list looks up only where the pointer stops
const previewId = ref<string | null>(null)
let previewTimer: ReturnType<typeof setTimeout> | null = null
function onPreview(id: string | null): void {
  if (previewTimer) clearTimeout(previewTimer)
  previewTimer = setTimeout(() => (previewId.value = id), 120)
}
function keepPreview(): void {
  if (previewTimer) clearTimeout(previewTimer)
}
const previewed = computed(() =>
  previewId.value && previewId.value !== project.value?.id
    ? (projectStore.projects.find((p) => p.id === previewId.value) ?? null)
    : null
)
const previewKey = computed(() => {
  const i = switcher.value?.rows.findIndex((p) => p.id === previewed.value?.id) ?? -1
  return i >= 0 && i < 9 ? `⌘${i + 1}` : null
})
const { detail: previewDetail, load: loadPreview } = useProjectDetail()
watch(previewed, (p) => void loadPreview(p))
watch(
  () => props.open,
  (open) => {
    if (!open) previewId.value = null
  }
)
onUnmounted(() => previewTimer && clearTimeout(previewTimer))

function choose(id: string): void {
  targets.select(id)
  if (!targets.pendingConfig.value) emit('close')
}
function confirm(): void {
  targets.confirmPending()
  emit('close')
}
function openPreferences(page: 'remotes' | 'environment'): void {
  emit('close')
  settingsStore.openModal(page)
}
// Production: the badge's own switch, and whether the assistant may change data there
const production = computed(
  () => project.value?.production ?? { treatAs: false, allowWrites: false }
)
function toggleProduction(key: 'treatAs' | 'allowWrites'): void {
  if (!project.value) return
  void projectStore.setProduction(project.value.id, {
    ...production.value,
    [key]: !production.value[key]
  })
}
// Break glass: confirmed in its own dialog; the menu closes first
const glass = useBreakGlassStore()
const glassLeft = computed(() => (project.value ? glass.left(project.value.path) : 0))
const glassModal = ref(false)
const glassLog = ref(false)
function breakGlass(): void {
  emit('close')
  glassModal.value = true
}
function endGlass(): void {
  if (project.value) void glass.end(project.value.path)
}
function openGlassLog(): void {
  emit('close')
  glassLog.value = true
}
function openFinder(): void {
  if (project.value) void window.electronAPI.showInFinder(project.value.path)
  emit('close')
}
</script>

<template>
  <BaseModal
    :open="open"
    title="Project"
    :size="project ? 'menu' : 'xs'"
    :anchor-el="anchorEl"
    @close="emit('close')"
  >
    <!-- One height with a project open, so hovering between projects does not resize the menu -->
    <div
      data-test="menu-body"
      class="flex text-xs"
      :class="project ? 'h-[min(440px,80vh)]' : 'max-h-[min(440px,80vh)]'"
    >
      <ProjectSwitcher
        ref="switcher"
        :active="project?.id ?? null"
        :class="project ? 'w-[210px] flex-none border-r theme-border' : 'w-full'"
        @opened="emit('close')"
        @preview="onPreview"
      />
      <div
        v-if="project && previewed"
        class="min-w-0 flex-1 overflow-y-auto p-3.5"
        @mouseenter="keepPreview"
        @mouseleave="onPreview(null)"
      >
        <ProjectPreview :project="previewed" :detail="previewDetail" compact>
          <template #footer>
            <p v-if="!previewDetail.exists" class="m-0 text-[11px] text-error">
              Can't open: the folder is gone
            </p>
            <p v-else class="m-0 text-[11px] theme-text-muted">
              Click to open<template v-if="previewKey"> · {{ previewKey }}</template>
            </p>
          </template>
        </ProjectPreview>
      </div>
      <div
        v-else-if="project"
        data-test="this-project"
        class="min-w-0 flex-1 overflow-y-auto pb-1.5"
        role="menu"
        @keydown="onKeydown"
      >
        <div class="flex items-center gap-2 px-3.5 pb-1 pt-3">
          <span class="truncate text-[13px] font-semibold theme-text-primary">{{
            project.name
          }}</span>
          <EnvironmentBadge />
          <span
            v-if="fileStore.gitBranch"
            class="ml-auto inline-flex flex-none items-center gap-1 rounded px-1.5 font-mono text-[10.5px] theme-bg-tertiary theme-text-secondary"
          >
            <GitBranch class="h-2.5 w-2.5" />{{ fileStore.gitBranch }}
          </span>
        </div>

        <div class="px-4 pb-1 pt-2 text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Run on
        </div>
        <div class="px-1.5">
          <button
            data-test="target"
            data-row
            type="button"
            role="menuitemradio"
            :aria-checked="targets.target.value === 'local'"
            :class="[
              ROW,
              targets.target.value === 'local'
                ? 'theme-bg-tertiary theme-text-primary'
                : 'theme-text-secondary'
            ]"
            @click="choose('local')"
          >
            <Check
              class="h-3 w-3 flex-none theme-accent"
              :class="{ 'opacity-0': targets.target.value !== 'local' }"
            />
            <Monitor class="h-3 w-3 flex-none theme-text-muted" />
            {{ machine }}
            <span class="ml-auto h-1.5 w-1.5 rounded-full theme-ok-bg"></span>
          </button>
          <button
            v-for="r in remotes"
            :key="r.id"
            data-test="target"
            data-row
            type="button"
            role="menuitemradio"
            :aria-checked="targets.target.value === r.id"
            :class="[
              ROW,
              targets.target.value === r.id
                ? 'theme-bg-tertiary theme-text-primary'
                : 'theme-text-secondary'
            ]"
            @click="choose(r.id)"
          >
            <Check
              class="h-3 w-3 flex-none theme-accent"
              :class="{ 'opacity-0': targets.target.value !== r.id }"
            />
            <Globe class="h-3 w-3 flex-none theme-text-muted" />
            <span class="flex-none">{{ r.label || r.host }}</span>
            <span class="min-w-0 truncate font-mono text-[10.5px] theme-text-muted"
              >{{ r.user }}@{{ r.host }}</span
            >
            <span
              class="ml-auto flex-none rounded px-1 text-[9px] font-bold uppercase tracking-[.06em]"
              :class="envClass(r.environment)"
            >
              {{ (r.environment || 'staging').slice(0, 4) }}
            </span>
          </button>
          <button
            data-test="manage-remotes"
            data-row
            type="button"
            role="menuitem"
            :class="[ROW, 'theme-text-muted']"
            @click="openPreferences('remotes')"
          >
            <span class="w-3 flex-none"></span>
            <Settings2 class="h-3 w-3 flex-none" />
            {{ remotes.length ? 'Manage remotes…' : 'Add remote…' }}
          </button>
        </div>

        <div class="px-4 pb-1 pt-3 text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Production
        </div>
        <div class="px-1.5">
          <div
            class="flex h-8 items-center gap-2 px-2.5 theme-text-secondary"
            title="Gate this project like production, whatever APP_ENV says"
          >
            Treat as production
            <PrefToggle
              class="ml-auto"
              data-row
              :model-value="production.treatAs"
              label="Treat as production"
              @update:model-value="toggleProduction('treatAs')"
            />
          </div>
          <div
            class="flex h-8 items-center gap-2 px-2.5 theme-text-secondary"
            title="Let the assistant propose data changes on a production database; each one still asks"
          >
            Allow assistant writes
            <PrefToggle
              class="ml-auto"
              data-row
              :model-value="production.allowWrites"
              label="Allow assistant writes"
              @update:model-value="toggleProduction('allowWrites')"
            />
          </div>
          <div
            v-if="glassLeft > 0"
            data-test="break-glass-on"
            class="flex h-8 items-center gap-2 rounded theme-err-soft px-2.5 text-error"
          >
            <Zap class="h-3 w-3 flex-none" />
            Break glass · {{ Math.ceil(glassLeft / 60) }} min
            <button
              data-test="break-glass-end"
              data-row
              type="button"
              class="ml-auto h-[22px] rounded-[5px] border theme-err-line px-2 text-[11px] text-error hover:theme-err-soft"
              @click="endGlass"
            >
              End
            </button>
          </div>
          <div class="flex items-center gap-1.5 px-2.5 pb-1 pt-1.5">
            <button
              v-if="glassLeft === 0"
              data-test="break-glass"
              data-row
              type="button"
              class="inline-flex h-[22px] items-center gap-1 rounded-[5px] border theme-err-line px-2 text-[11px] text-error hover:theme-err-soft"
              @click="breakGlass"
            >
              <Zap class="h-3 w-3" /> Break glass…
            </button>
            <button
              data-test="break-glass-log"
              data-row
              type="button"
              class="h-[22px] rounded-[5px] px-2 text-[11px] theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
              @click="openGlassLog"
            >
              Log
            </button>
          </div>
        </div>

        <div class="mx-2.5 my-1.5 h-px theme-border-bg"></div>
        <div class="flex gap-1.5 px-4 pt-0.5">
          <button
            data-test="open-finder"
            data-row
            type="button"
            class="inline-flex h-[22px] items-center gap-1.5 rounded-[5px] border theme-border px-2 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
            @click="openFinder"
          >
            <FolderOpen class="h-3 w-3" /> Open in Finder
          </button>
          <button
            data-test="project-settings"
            data-row
            type="button"
            class="inline-flex h-[22px] items-center gap-1.5 rounded-[5px] border theme-border px-2 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
            @click="openPreferences('environment')"
          >
            <Settings2 class="h-3 w-3" /> Project settings
          </button>
        </div>
      </div>
    </div>
  </BaseModal>

  <!-- The first switch to a remote asks, as the toolbar did -->
  <BaseModal
    :open="!!targets.pendingConfig.value"
    title="Switch to remote"
    size="sm"
    initial-focus="[data-test='cancel-remote']"
    @close="targets.cancelPending()"
  >
    <div class="flex items-start gap-3 p-4">
      <Globe class="mt-0.5 h-4 w-4 flex-none text-[var(--warning-color)]" />
      <div>
        <p class="text-sm theme-text-primary">
          You're about to run commands on
          <span class="font-semibold">{{ targets.pendingConfig.value?.label || 'Remote' }}</span>
          <span class="theme-text-muted">
            ({{ targets.pendingConfig.value?.user }}@{{ targets.pendingConfig.value?.host }})
          </span>
        </p>
        <p class="mt-2 text-xs theme-text-muted">
          Commands will execute against the remote server's data.
        </p>
      </div>
    </div>
    <template #footer>
      <button
        data-test="cancel-remote"
        type="button"
        class="rounded px-3 py-1 text-xs theme-bg-tertiary theme-text-secondary transition-colors hover:theme-bg-hover"
        @click="targets.cancelPending()"
      >
        Cancel
      </button>
      <button
        data-test="confirm-remote"
        type="button"
        class="rounded theme-accent-bg theme-accent-text px-3 py-1 text-xs font-medium transition-colors"
        @click="confirm"
      >
        Continue
      </button>
    </template>
  </BaseModal>
  <BreakGlassModal
    v-if="glassModal && project"
    :open="glassModal"
    :project-path="project.path"
    :project-name="project.name"
    @close="glassModal = false"
  />
  <BreakGlassLogModal
    v-if="glassLog && project"
    :open="glassLog"
    :project-path="project.path"
    @close="glassLog = false"
  />
</template>

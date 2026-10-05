<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Check,
  Globe,
  Monitor,
  Settings2,
  ArrowLeftRight,
  FolderOpen,
  ShieldAlert
} from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import { useExecutionTarget } from '../../composables/useExecutionTarget'
import { usePalette } from '../../composables/usePalette'
import BaseModal from '../UI/BaseModal.vue'
import BreakGlassModal from './BreakGlassModal.vue'
import BreakGlassLogModal from './BreakGlassLogModal.vue'
import { useBreakGlassStore } from '../../stores/breakGlassStore'

// Under the project button: where the code runs, then the project itself
defineProps<{ open: boolean; anchorEl: HTMLElement | null }>()
const emit = defineEmits<{ close: []; manageRemotes: [] }>()

const projectStore = useProjectStore()
const palette = usePalette()
const targets = useExecutionTarget()

const project = computed(() => projectStore.activeProject)
const remotes = computed(() => project.value?.sshConfigs ?? [])
const ENV_COLOR: Record<string, string> = {
  production: 'text-red-400 bg-red-500/20',
  staging: 'text-orange-400 bg-orange-500/20',
  testing: 'text-blue-400 bg-blue-500/20',
  development: 'text-emerald-400 bg-emerald-500/20'
}
const envClass = (env?: string) => ENV_COLOR[env ?? 'staging'] ?? ENV_COLOR.staging

const ROW =
  'flex h-7 w-full items-center gap-2 rounded px-2.5 text-left hover:theme-bg-hover hover:theme-text-primary'

// ↑↓ walk the rows; ↵ is the button's own click
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const rows = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')]
  const i = rows.indexOf(document.activeElement as HTMLElement)
  const next = rows[(i + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

function choose(id: string): void {
  targets.select(id)
  if (!targets.pendingConfig.value) emit('close')
}
function confirm(): void {
  targets.confirmPending()
  emit('close')
}
function manageRemotes(): void {
  emit('manageRemotes')
  emit('close')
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
const glassOn = computed(() => !!project.value && glass.left(project.value.path) > 0)
const glassModal = ref(false)
const glassLog = ref(false)
function breakGlass(): void {
  if (!project.value) return
  if (glassOn.value) {
    void glass.end(project.value.path)
    return
  }
  emit('close')
  glassModal.value = true
}
function openGlassLog(): void {
  emit('close')
  glassLog.value = true
}
function switchProject(): void {
  emit('close')
  palette.open({ group: 'projects' })
}
function openFinder(): void {
  if (project.value) void window.electronAPI.showInFinder(project.value.path)
  emit('close')
}
async function openProject(): Promise<void> {
  emit('close')
  await projectStore.selectProject()
}
function activate(id: string): void {
  const p = projectStore.projects.find((x) => x.id === id)
  emit('close')
  if (p) projectStore.setActiveProject(p)
}
</script>

<template>
  <BaseModal :open="open" title="Project" size="xs" :anchor-el="anchorEl" @close="emit('close')">
    <div class="p-1.5 text-xs" role="menu" @keydown="onKeydown">
      <template v-if="project">
        <div class="px-2.5 pb-1 pt-1 text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Run on
        </div>
        <button
          data-test="target"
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
          Local
          <span class="ml-auto h-1.5 w-1.5 rounded-full bg-emerald-400"></span>
        </button>
        <button
          v-for="r in remotes"
          :key="r.id"
          data-test="target"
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
          <span class="min-w-0 truncate">{{ r.label || r.host }}</span>
          <span
            class="ml-auto rounded px-1 text-[9px] font-bold uppercase tracking-[.06em]"
            :class="envClass(r.environment)"
          >
            {{ (r.environment || 'staging').slice(0, 4) }}
          </span>
        </button>
        <button
          data-test="manage-remotes"
          type="button"
          role="menuitem"
          :class="[ROW, 'pl-[30px] theme-text-muted']"
          @click="manageRemotes"
        >
          <Settings2 class="h-3 w-3 flex-none" />
          {{ remotes.length ? 'Manage remotes…' : 'Add remote…' }}
        </button>
        <div class="mx-1 my-1.5 h-px theme-border-bg"></div>
        <div class="px-2.5 pb-1 pt-1 text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Production
        </div>
        <button
          data-test="treat-as-production"
          type="button"
          role="menuitemcheckbox"
          :aria-checked="production.treatAs"
          :class="[ROW, 'theme-text-secondary']"
          title="Gate this project like production, whatever APP_ENV says"
          @click="toggleProduction('treatAs')"
        >
          <Check
            class="h-3 w-3 flex-none theme-accent"
            :class="{ 'opacity-0': !production.treatAs }"
          />
          <ShieldAlert class="h-3 w-3 flex-none theme-text-muted" />
          Treat as production
        </button>
        <button
          data-test="allow-production-writes"
          type="button"
          role="menuitemcheckbox"
          :aria-checked="production.allowWrites"
          :class="[ROW, 'theme-text-secondary']"
          title="Let the assistant propose data changes on a production database; each one still asks"
          @click="toggleProduction('allowWrites')"
        >
          <Check
            class="h-3 w-3 flex-none theme-accent"
            :class="{ 'opacity-0': !production.allowWrites }"
          />
          <span class="pl-[18px]">Allow assistant writes</span>
        </button>
        <button
          data-test="break-glass"
          type="button"
          role="menuitem"
          :class="[ROW, 'pl-[30px] text-error']"
          @click="breakGlass"
        >
          {{ glassOn ? 'End break glass' : 'Break glass…' }}
        </button>
        <button
          data-test="break-glass-log"
          type="button"
          role="menuitem"
          :class="[ROW, 'pl-[30px] theme-text-secondary']"
          @click="openGlassLog"
        >
          Break glass log
        </button>
        <div class="mx-1 my-1.5 h-px theme-border-bg"></div>
        <button
          data-test="switch-project"
          type="button"
          role="menuitem"
          :class="[ROW, 'pl-[30px] theme-text-secondary']"
          @click="switchProject"
        >
          <ArrowLeftRight class="h-3 w-3 flex-none theme-text-muted" />
          Switch project…
          <kbd class="ml-auto font-mono text-[10px] theme-text-muted">⌘P</kbd>
        </button>
        <button
          data-test="open-finder"
          type="button"
          role="menuitem"
          :class="[ROW, 'pl-[30px] theme-text-secondary']"
          @click="openFinder"
        >
          <FolderOpen class="h-3 w-3 flex-none theme-text-muted" />
          Open in Finder
        </button>
      </template>
      <template v-else>
        <button
          data-test="open-project"
          type="button"
          role="menuitem"
          :class="[ROW, 'theme-text-secondary']"
          @click="openProject"
        >
          <FolderOpen class="h-3 w-3 flex-none theme-text-muted" />
          Open…
          <kbd class="ml-auto font-mono text-[10px] theme-text-muted">⌘O</kbd>
        </button>
        <div v-if="projectStore.projects.length" class="mx-1 my-1.5 h-px theme-border-bg"></div>
        <button
          v-for="p in projectStore.projects"
          :key="p.id"
          data-test="recent-project"
          type="button"
          role="menuitem"
          :class="[ROW, 'theme-text-secondary']"
          @click="activate(p.id)"
        >
          <span class="flex-none">{{ p.name }}</span>
          <span class="ml-auto min-w-0 truncate font-mono text-[10px] theme-text-muted">{{
            p.path
          }}</span>
        </button>
      </template>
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
        class="rounded bg-[var(--warning-color)] px-3 py-1 text-xs font-medium text-black transition-colors"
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

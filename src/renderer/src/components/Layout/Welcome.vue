<script setup lang="ts">
import { byRecent } from '../../utils/projectOrder'
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { FolderOpen } from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import { useConfirm } from '../../composables/useConfirm'
import { notify } from '../../stores/noticeStore'
import { relativeTime } from '../../utils/relativeTime'
import WelcomeFirstRun from './WelcomeFirstRun.vue'
import ProjectAvatar from './ProjectAvatar.vue'
import ModeIcon from './ModeIcon.vue'
import ProjectPreview from './ProjectPreview.vue'
import { useProjectDetail } from '../../composables/useProjectDetail'
import type { Project } from '@shared/types'

// No project open: recent projects on the left, the selected one in detail on the right
const projectStore = useProjectStore()
const confirm = useConfirm()

const sorted = computed<Project[]>(() => [...projectStore.projects].sort(byRecent))
const selectedId = ref<string | null>(sorted.value[0]?.id ?? null)
const selected = computed(() => sorted.value.find((p) => p.id === selectedId.value) ?? null)
watch(sorted, (list) => {
  if (!list.some((p) => p.id === selectedId.value)) selectedId.value = list[0]?.id ?? null
})

// Looked up for the selected project only (its favicon is already read with its row)
const { detail, load } = useProjectDetail()
// A selection moved by ↑↓ settles first, so holding the key spawns git only where it stops
let viaKeys = false
watch(
  selected,
  (p) => {
    void load(p, false, viaKeys ? 100 : 0)
    viaKeys = false
  },
  { immediate: true }
)

// Each project's favicon, read once per project as its row appears
const icons = reactive<Record<string, string | null>>({})
watch(
  sorted,
  (list) => {
    for (const p of list) {
      if (p.id in icons) continue
      icons[p.id] = null
      window.electronAPI
        .projectIcon(p.id)
        .then((url) => (icons[p.id] = url))
        .catch(() => {})
    }
  },
  { immediate: true }
)

function open(): void {
  if (selected.value && detail.exists) void projectStore.openProject(selected.value.id)
}
const listEl = ref<HTMLElement | null>(null)
function select(id: string): void {
  selectedId.value = id
  void nextTick(() =>
    listEl.value?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' })
  )
}
function onListKeydown(e: KeyboardEvent): void {
  const i = sorted.value.findIndex((p) => p.id === selectedId.value)
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const next =
      sorted.value[
        Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), sorted.value.length - 1)
      ]
    if (next) {
      viaKeys = true
      select(next.id)
    }
  } else if (e.key === 'Enter') {
    e.preventDefault()
    open()
  }
}

function showInFinder(): void {
  if (selected.value) void window.electronAPI.showInFinder(selected.value.path)
}

async function remove(): Promise<void> {
  const p = selected.value
  if (!p) return
  const ok = await confirm.ask({
    title: 'Remove from list',
    message: `${p.name} leaves the list. The folder is not touched.`,
    confirmLabel: 'Remove',
    destructive: true
  })
  if (!ok) return
  try {
    await projectStore.removeProject(p.id)
  } catch (e) {
    notify({ kind: 'error', message: `Not removed: ${e instanceof Error ? e.message : String(e)}` })
  }
}

// A folder dropped anywhere on the page goes through the same check as Open folder
const dragging = ref(false)
function onDragOver(e: DragEvent): void {
  e.preventDefault()
  dragging.value = true
}
function onDrop(e: DragEvent): void {
  e.preventDefault()
  dragging.value = false
  const file = e.dataTransfer?.files?.[0]
  if (!file) return
  const path = window.electronAPI.getPathForFile(file)
  if (path) void projectStore.addFolder(path)
}

// The app reads the project list here at start (no project is open then), as the sidebar list did
// Until the first read answers, neither the list nor the first-run page shows (no flash)
const loaded = ref(projectStore.projects.length > 0)
onMounted(async () => {
  if (!loaded.value) await projectStore.loadProjects()
  loaded.value = true
  await nextTick()
  listEl.value?.focus()
})
</script>

<template>
  <div
    data-test="welcome"
    class="flex flex-1 items-center justify-center overflow-hidden p-6 theme-bg-primary"
    @dragover="onDragOver"
    @dragleave="dragging = false"
    @drop="onDrop"
  >
    <WelcomeFirstRun
      v-if="loaded && sorted.length === 0"
      :dragging="dragging"
      @choose="projectStore.selectProject()"
    />
    <div
      v-else-if="loaded"
      class="flex h-[600px] max-h-full w-[900px] max-w-full overflow-hidden rounded-lg border"
      :class="dragging ? 'border-[var(--accent-color)]' : 'theme-border'"
    >
      <div class="flex w-[300px] flex-none flex-col border-r theme-border theme-bg-secondary">
        <div
          class="px-4 pb-2 pt-3.5 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >
          Recent
        </div>
        <div
          ref="listEl"
          role="listbox"
          tabindex="0"
          aria-label="Recent projects"
          class="min-h-0 flex-1 overflow-y-auto px-2 outline-none"
          @keydown="onListKeydown"
        >
          <div
            v-for="p in sorted"
            :key="p.id"
            role="option"
            :aria-selected="p.id === selectedId"
            class="flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1.5"
            :class="
              p.id === selectedId
                ? 'theme-bg-tertiary theme-text-primary'
                : 'theme-text-secondary hover:theme-bg-hover'
            "
            @click="select(p.id)"
            @dblclick="(select(p.id), open())"
          >
            <ProjectAvatar
              :name="p.name"
              :src="icons[p.id]"
              :size="24"
              :active="p.id === selectedId"
            />
            <span class="min-w-0 flex-1">
              <span class="block truncate text-[12.5px]">{{ p.name }}</span>
              <span class="block truncate font-mono text-[10px] theme-text-muted">{{
                p.path
              }}</span>
            </span>
            <ModeIcon :mode="p.docker?.executionMode ?? 'local'" />
            <span class="flex-none text-[10.5px] theme-text-muted">{{
              relativeTime(p.lastOpened)
            }}</span>
          </div>
        </div>
        <div class="flex flex-col gap-1.5 border-t theme-border p-3">
          <button
            type="button"
            class="inline-flex h-[26px] items-center justify-center gap-1.5 rounded-[5px] border theme-border text-xs theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
            @click="projectStore.selectProject()"
          >
            <FolderOpen class="h-3.5 w-3.5" /> Open folder…
            <span class="font-mono text-[10px] theme-text-muted">⌘O</span>
          </button>
          <span class="text-center text-[11px] theme-text-muted">or drop a folder here</span>
        </div>
      </div>

      <ProjectPreview
        v-if="selected"
        class="flex-1 px-8 py-7"
        :project="selected"
        :detail="detail"
        :icon="icons[selected.id]"
      >
        <template #action>
          <button
            data-test="welcome-open"
            type="button"
            class="inline-flex h-[28px] items-center gap-1.5 rounded-[5px] px-3.5 text-xs font-semibold theme-accent-bg disabled:opacity-40"
            :style="{ color: 'var(--accent-text)' }"
            :disabled="!detail.exists"
            @click="open"
          >
            Open <span class="font-mono opacity-60">↵</span>
          </button>
        </template>
        <template #footer>
          <div class="mt-auto flex gap-2">
            <button
              type="button"
              class="inline-flex h-[22px] items-center gap-1.5 rounded-[5px] border theme-border px-2 text-[11px] theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
              @click="showInFinder"
            >
              <FolderOpen class="h-3 w-3" /> Show in Finder
            </button>
            <button
              data-test="welcome-remove"
              type="button"
              class="h-[22px] rounded-[5px] px-2 text-[11px] theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
              @click="remove"
            >
              Remove from list
            </button>
          </div>
        </template>
      </ProjectPreview>
    </div>
  </div>
</template>

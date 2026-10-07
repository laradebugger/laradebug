<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { Search, Plus } from 'lucide-vue-next'
import { useProjectStore } from '../../stores/projectStore'
import type { Project } from '@shared/types'

// The project menu's left column: every project, newest first, filtered as you type
defineProps<{ active: string | null }>()
// preview: the project under the pointer or keyboard focus, null when it leaves the list
const emit = defineEmits<{ opened: []; preview: [id: string | null] }>()

const projectStore = useProjectStore()
const query = ref('')
const filterEl = ref<HTMLInputElement | null>(null)

const rows = computed<Project[]>(() => {
  const q = query.value.trim().toLowerCase()
  return [...projectStore.projects]
    .sort((a, b) => Date.parse(b.lastOpened) - Date.parse(a.lastOpened))
    .filter((p) => !q || p.name.toLowerCase().includes(q) || p.path.toLowerCase().includes(q))
})

// Projects whose folder is gone: shown, previewed, never opened from here
const missing = ref(new Set<string>())
async function checkFolders(): Promise<void> {
  const gone = await Promise.all(
    projectStore.projects.map(async (p) => {
      const exists = await Promise.resolve()
        .then(() => window.electronAPI.projectExists(p.id))
        .catch(() => true)
      return exists === false ? p.id : null
    })
  )
  missing.value = new Set(gone.filter((id): id is string => id !== null))
}

async function open(p: Project): Promise<void> {
  if (missing.value.has(p.id)) return
  if (await projectStore.openProject(p.id)) emit('opened')
}
function openFolder(): void {
  emit('opened')
  void projectStore.selectProject()
}

// ↑↓ walk the rows; ↓ from the filter enters the list
function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const list = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-row]')]
  const i = list.indexOf(document.activeElement as HTMLElement)
  const next = list[(i + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length]
  if (next) {
    e.preventDefault()
    next.focus()
  }
}

onMounted(() => {
  filterEl.value?.focus()
  void checkFolders()
})
defineExpose({ rows, open })
</script>

<template>
  <div class="flex min-h-0 flex-col theme-bg-primary" @keydown="onKeydown">
    <div class="p-2">
      <label
        class="flex h-[26px] items-center gap-1.5 rounded-[5px] border theme-edge focus-within:theme-edge-focus px-2 theme-bg-secondary"
      >
        <Search class="h-3 w-3 flex-none theme-text-muted" />
        <input
          ref="filterEl"
          v-model="query"
          data-test="switcher-filter"
          type="text"
          aria-label="Filter projects"
          placeholder="Projects"
          spellcheck="false"
          class="input-bare min-w-0 flex-1 bg-transparent text-xs theme-text-primary placeholder:theme-text-muted"
        />
      </label>
    </div>
    <div
      data-test="switcher-list"
      class="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1.5"
      role="menu"
      aria-label="Projects"
      @mouseleave="emit('preview', null)"
    >
      <button
        v-for="(p, i) in rows"
        :key="p.id"
        data-test="switcher-row"
        data-row
        type="button"
        role="menuitem"
        class="flex w-full flex-col rounded px-2.5 py-1.5 text-left text-xs hover:theme-bg-hover"
        :class="[
          p.id === active ? 'theme-bg-tertiary theme-text-primary' : 'theme-text-secondary',
          missing.has(p.id) && 'cursor-default opacity-60'
        ]"
        :aria-disabled="missing.has(p.id) ? 'true' : undefined"
        @click="open(p)"
        @mouseenter="emit('preview', p.id)"
        @focus="emit('preview', p.id)"
      >
        <span class="flex w-full items-center gap-2">
          <span data-test="switcher-name" class="min-w-0 truncate">{{ p.name }}</span>
          <kbd v-if="i < 9" class="ml-auto font-mono text-[10px] theme-text-muted"
            >⌘{{ i + 1 }}</kbd
          >
        </span>
        <span v-if="missing.has(p.id)" class="w-full truncate text-[10px] text-error"
          >folder not found</span
        >
        <span v-else class="w-full truncate font-mono text-[10px] theme-text-muted">{{
          p.path
        }}</span>
      </button>
      <p v-if="rows.length === 0" class="m-0 px-2.5 py-2 text-[11px] theme-text-muted">
        No project matches
      </p>
    </div>
    <div class="mx-1.5 my-1 h-px theme-border-bg"></div>
    <button
      data-test="switcher-open-folder"
      data-row
      type="button"
      role="menuitem"
      class="mx-1.5 mb-1.5 flex h-7 items-center gap-2 rounded px-2.5 text-left text-xs theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
      @click="openFolder"
    >
      <Plus class="h-3 w-3 flex-none" />
      Open folder…
      <kbd class="ml-auto font-mono text-[10px] theme-text-muted">⌘O</kbd>
    </button>
  </div>
</template>

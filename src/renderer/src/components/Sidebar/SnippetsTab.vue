<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import {
  Search,
  Plus,
  Folder,
  ChevronDown,
  ChevronRight,
  Play,
  MoreHorizontal
} from 'lucide-vue-next'
import { slugify } from '@shared/snippets'
import type { SnippetEntry, SnippetListing, SnippetRef, SnippetScope } from '@shared/types'
import { useSnippetsStore } from '../../stores/snippetsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useConfirm } from '../../composables/useConfirm'
import { useFileWatcher } from '../../composables/useFileWatcher'
import { notify } from '../../stores/noticeStore'
import BaseModal from '../UI/BaseModal.vue'

// The Snippets tab: this project's (.laradebug/snippets, in git) and everywhere's, by folder
const emit = defineEmits<{ insert: [code: string]; run: [ref: SnippetRef] }>()

const store = useSnippetsStore()
const projects = useProjectStore()
const files = useFileStore()
const confirm = useConfirm()
// The project watcher runs while the Files tab shows; this tab keeps it running too, so a change
// on disk (a git pull) reaches the list below
useFileWatcher(() => projects.activeProject?.path)

const query = ref('')
const collapsed = ref(new Set<string>())
const DRAG_TYPE = 'application/x-laradebug-snippet'

interface Section {
  scope: SnippetScope
  label: string
  listing: SnippetListing
}
const sections = computed<Section[]>(() => [
  ...(projects.activeProject
    ? [{ scope: 'project' as const, label: 'This project', listing: store.project }]
    : []),
  { scope: 'global' as const, label: 'Everywhere', listing: store.global }
])

function matches(e: SnippetEntry, folderName: string): boolean {
  const q = query.value.trim().toLowerCase()
  if (!q) return true
  return [e.name, folderName, e.firstLine].some((t) => t.toLowerCase().includes(q))
}
function folderView(s: Section) {
  return s.listing.folders
    .map((f) => ({
      ...f,
      key: `${s.scope}:${f.slug}`,
      snippets: s.listing.snippets.filter((e) => e.folder === f.slug && matches(e, f.name))
    }))
    .filter((f) => !query.value.trim() || f.snippets.length > 0)
}
const rootView = (s: Section) =>
  s.listing.snippets.filter((e) => e.folder === null && matches(e, ''))

const refOf = (e: SnippetEntry): SnippetRef => ({
  scope: e.scope,
  ...(e.scope === 'project' ? { projectId: e.projectId } : {}),
  folder: e.folder,
  slug: e.slug
})
const other = (scope: SnippetScope): SnippetScope => (scope === 'project' ? 'global' : 'project')

function toggle(key: string): void {
  const next = new Set(collapsed.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  collapsed.value = next
}

async function open(e: SnippetEntry): Promise<void> {
  try {
    await files.openSnippet(refOf(e))
  } catch (err) {
    notify({ kind: 'error', message: store.errorText(err) })
  }
}
async function insert(e: SnippetEntry): Promise<void> {
  try {
    emit('insert', await window.electronAPI.snippetsRead(refOf(e)))
  } catch (err) {
    notify({ kind: 'error', message: store.errorText(err) })
  }
}

// ⋯ on a row, + in the header: small menus under their button
const menuFor = ref<SnippetEntry | null>(null)
const menuAnchor = ref<HTMLElement | null>(null)
const newMenu = ref(false)
const newAnchor = ref<HTMLElement | null>(null)
function openMenu(e: SnippetEntry, ev: MouseEvent): void {
  menuAnchor.value = ev.currentTarget as HTMLElement
  menuFor.value = e
}

// One name field, for a rename or something new; ↵ commits, ⎋ leaves
type Naming =
  | { kind: 'rename'; entry: SnippetEntry }
  | { kind: 'renameFolder'; scope: SnippetScope; slug: string; name: string }
  | { kind: 'snippet' | 'folder'; scope: SnippetScope }
const naming = ref<Naming | null>(null)
const nameText = ref('')
const nameEl = ref<HTMLInputElement | null>(null)
async function startNaming(n: Naming): Promise<void> {
  menuFor.value = null
  newMenu.value = false
  folderMenu.value = null
  naming.value = n
  nameText.value = n.kind === 'rename' ? n.entry.name : n.kind === 'renameFolder' ? n.name : ''
  await nextTick()
  nameEl.value?.focus()
  nameEl.value?.select()
}
const namingLabel = computed(() => {
  const n = naming.value
  if (!n) return ''
  if (n.kind === 'rename') return `Rename ${n.entry.name}`
  if (n.kind === 'renameFolder') return `Rename the ${n.name} folder`
  return `New ${n.kind} in ${n.scope === 'project' ? 'this project' : 'everywhere'}`
})
async function commitName(): Promise<void> {
  const n = naming.value
  if (!n) return
  const slug = slugify(nameText.value)
  if (!slug) {
    notify({ kind: 'warning', message: 'A name needs a letter or a digit' })
    return
  }
  naming.value = null
  const projectId = projects.activeProject?.id
  if (n.kind === 'rename') {
    await store.rename(refOf(n.entry), slug)
  } else if (n.kind === 'renameFolder') {
    if (slug !== n.slug) await store.renameFolder(n.scope, n.slug, slug)
  } else if (n.kind === 'folder') {
    await store.createFolder(n.scope, slug)
  } else {
    const ref: SnippetRef =
      n.scope === 'project'
        ? { scope: 'project', projectId, folder: null, slug }
        : { scope: 'global', folder: null, slug }
    if (await store.save(ref, '', true)) await files.openSnippet(ref)
  }
}
function onNameKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    void commitName()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    naming.value = null
  }
}

// + asks where: this project's (when one is open) or everywhere's, for a snippet or a folder
const newOptions = computed(() => {
  const scopes: SnippetScope[] = projects.activeProject ? ['project', 'global'] : ['global']
  const where = (sc: SnippetScope) => (sc === 'project' ? 'in this project' : 'everywhere')
  return (['snippet', 'folder'] as const).flatMap((kind) =>
    scopes.map((scope) => ({
      id: `menu-new-${kind}-${scope}`,
      kind,
      scope,
      label: `New ${kind} ${where(scope)}…`
    }))
  )
})

// ⋯ on a folder: rename it, or move it (and its snippets) to the Trash
const folderMenu = ref<{ scope: SnippetScope; slug: string; name: string } | null>(null)
const folderAnchor = ref<HTMLElement | null>(null)
function openFolderMenu(scope: SnippetScope, f: { slug: string; name: string }, ev: MouseEvent) {
  folderAnchor.value = ev.currentTarget as HTMLElement
  folderMenu.value = { scope, slug: f.slug, name: f.name }
}
async function removeFolder(): Promise<void> {
  const f = folderMenu.value
  folderMenu.value = null
  if (!f) return
  const ok = await confirm.ask({
    title: 'Delete folder',
    message: `${f.name} and the snippets in it move to the Trash.`,
    confirmLabel: 'Delete',
    destructive: true
  })
  if (!ok) return
  await store.trash(
    f.scope === 'project'
      ? { scope: 'project', projectId: projects.activeProject?.id, folder: f.slug }
      : { scope: 'global', folder: f.slug }
  )
}

async function copyToOther(e: SnippetEntry): Promise<void> {
  menuFor.value = null
  await store.copy(refOf(e), other(e.scope))
}
async function reveal(e: SnippetEntry): Promise<void> {
  menuFor.value = null
  await window.electronAPI.snippetsReveal(refOf(e)).catch(() => {})
}
async function remove(e: SnippetEntry): Promise<void> {
  menuFor.value = null
  const ok = await confirm.ask({
    title: 'Delete snippet',
    message: `${e.name} moves to the Trash.`,
    confirmLabel: 'Delete',
    destructive: true
  })
  if (ok) await store.trash(refOf(e))
}

// Drag a row onto a folder or a section: moves it; with ⌥ (or into the other scope) copies it
function onDragStart(e: SnippetEntry, ev: DragEvent): void {
  ev.dataTransfer?.setData(DRAG_TYPE, JSON.stringify(refOf(e)))
}
function dragged(ev: DragEvent): SnippetRef | null {
  try {
    return JSON.parse(ev.dataTransfer?.getData(DRAG_TYPE) ?? '') as SnippetRef
  } catch {
    return null
  }
}
async function onDrop(ev: DragEvent, scope: SnippetScope, folder: string | null): Promise<void> {
  ev.preventDefault()
  ev.stopPropagation()
  const ref = dragged(ev)
  if (!ref) return
  // Within a section a drop moves (⌥ copies); onto the other section it copies. Either way the
  // snippet lands in the section and folder it was dropped on
  if (ref.scope === scope && !ev.altKey) {
    if (ref.folder !== folder) await store.move(ref, folder)
  } else {
    await store.copy(ref, scope, folder)
  }
}

// Fresh from disk: on mount, on a project switch, after a change under .laradebug/snippets
// (a git pull), and when the old snippets.json has been converted
let stopWatch: (() => void) | null = null
let stopConverted: (() => void) | null = null
onMounted(() => {
  void store.refresh()
  stopWatch = window.electronAPI.onWatcherFileChange((_root, event) => {
    if (event.path.includes('/.laradebug/snippets/')) void store.refresh()
  })
  stopConverted = window.electronAPI.onSnippetsConverted(() => void store.refresh())
})
onUnmounted(() => {
  stopWatch?.()
  stopConverted?.()
})
watch(
  () => projects.activeProject?.id,
  () => void store.refresh()
)
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div class="flex gap-1.5 border-b theme-border px-2.5 py-2">
      <label
        class="flex h-[26px] min-w-0 flex-1 items-center gap-1.5 rounded-[5px] border theme-edge focus-within:theme-edge-focus px-2 theme-bg-primary"
      >
        <Search class="h-3 w-3 flex-none theme-text-muted" />
        <input
          v-model="query"
          data-test="snippet-filter"
          type="text"
          aria-label="Filter snippets"
          placeholder="Filter snippets"
          spellcheck="false"
          class="input-bare min-w-0 flex-1 bg-transparent text-xs theme-text-primary placeholder:theme-text-muted"
        />
        <kbd class="font-mono text-[10px] theme-text-muted">⌘⇧S</kbd>
      </label>
      <button
        ref="newAnchor"
        data-test="snippet-new"
        type="button"
        aria-label="New snippet or folder"
        class="flex h-[26px] w-[26px] flex-none items-center justify-center rounded-[5px] border theme-border theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        @click="newMenu = true"
      >
        <Plus class="h-3.5 w-3.5" />
      </button>
    </div>

    <div
      v-if="naming"
      class="flex flex-col gap-1 border-b theme-border px-2.5 py-2 text-[11px] theme-text-muted"
    >
      {{ namingLabel }}
      <input
        ref="nameEl"
        v-model="nameText"
        data-test="name-input"
        type="text"
        aria-label="Name"
        spellcheck="false"
        class="h-[26px] rounded-[5px] border border-[var(--accent-color)] px-2 text-xs theme-bg-primary theme-text-primary"
        @keydown="onNameKeydown"
        @blur="naming = null"
      />
    </div>

    <div class="min-h-0 flex-1 overflow-y-auto pb-2">
      <section
        v-for="s in sections"
        :key="s.scope"
        data-test="snippet-section"
        @dragover.prevent
        @drop="onDrop($event, s.scope, null)"
      >
        <div
          class="flex items-center gap-2 whitespace-nowrap px-3 pb-1 pt-2.5 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >
          {{ s.label }}
          <span
            v-if="s.scope === 'project'"
            class="min-w-0 truncate rounded px-1.5 font-mono normal-case tracking-normal theme-bg-tertiary theme-text-secondary"
            >.laradebug/snippets</span
          >
          <span class="ml-auto flex-none normal-case tracking-normal opacity-70">{{
            s.scope === 'project' ? 'in git' : 'app data'
          }}</span>
        </div>

        <template v-for="f in folderView(s)" :key="f.key">
          <div class="group/folder relative">
            <button
              data-test="snippet-folder"
              type="button"
              class="flex h-6 w-full items-center gap-1.5 px-2.5 text-left text-[12.5px] theme-text-secondary hover:theme-bg-hover"
              @click="toggle(f.key)"
              @dragover.prevent
              @drop="onDrop($event, s.scope, f.slug)"
            >
              <component :is="collapsed.has(f.key) ? ChevronRight : ChevronDown" class="h-3 w-3" />
              <Folder class="h-3.5 w-3.5 theme-text-muted" />
              {{ f.name }}
              <span class="ml-auto text-[11px] theme-text-muted group-hover/folder:invisible">{{
                f.snippets.length
              }}</span>
            </button>
            <button
              data-test="folder-more"
              type="button"
              :aria-label="`More for the ${f.name} folder`"
              class="absolute right-1.5 top-0.5 hidden h-5 w-5 items-center justify-center rounded theme-text-muted hover:theme-bg-tertiary hover:theme-text-primary group-hover/folder:flex focus:flex"
              @click.stop="openFolderMenu(s.scope, f, $event)"
            >
              <MoreHorizontal class="h-3 w-3" />
            </button>
          </div>
          <template v-if="!collapsed.has(f.key)">
            <div
              v-for="e in f.snippets"
              :key="e.slug"
              data-test="snippet-row"
              role="button"
              tabindex="0"
              draggable="true"
              class="group relative flex h-10 cursor-pointer flex-col justify-center gap-0.5 pl-7 pr-2.5 hover:theme-bg-tertiary"
              :class="{ 'opacity-50': e.unreadable }"
              @click="open(e)"
              @keydown.enter.self="open(e)"
              @dragstart="onDragStart(e, $event)"
            >
              <span class="flex items-center gap-1.5 text-[12.5px] theme-text-primary">
                <span class="truncate">{{ e.name }}</span>
                <span
                  v-if="e.fields"
                  class="flex-none rounded px-1.5 text-[10px] theme-bg-tertiary theme-text-secondary"
                  >{{ e.fields }} {{ e.fields === 1 ? 'field' : 'fields' }}</span
                >
              </span>
              <span class="truncate font-mono text-[10.5px] theme-text-muted">{{
                e.unreadable ? "can't be read" : e.firstLine
              }}</span>
              <span
                class="absolute right-2 top-2 hidden gap-1 group-hover:inline-flex group-focus-within:inline-flex"
              >
                <button
                  data-test="snippet-insert"
                  type="button"
                  class="h-[22px] rounded-[5px] border theme-border px-2 text-[11px] theme-bg-secondary theme-text-secondary hover:theme-text-primary"
                  @click.stop="insert(e)"
                >
                  Insert <kbd class="font-mono text-[10px] theme-text-muted">↵</kbd>
                </button>
                <button
                  data-test="snippet-run"
                  type="button"
                  :aria-label="`Run ${e.name}`"
                  class="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] border theme-border theme-bg-secondary theme-text-secondary hover:theme-text-primary"
                  @click.stop="emit('run', refOf(e))"
                >
                  <Play class="h-2.5 w-2.5" />
                </button>
                <button
                  data-test="snippet-more"
                  type="button"
                  :aria-label="`More for ${e.name}`"
                  class="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] border theme-border theme-bg-secondary theme-text-secondary hover:theme-text-primary"
                  @click.stop="openMenu(e, $event)"
                >
                  <MoreHorizontal class="h-3 w-3" />
                </button>
              </span>
            </div>
          </template>
        </template>

        <div
          v-for="e in rootView(s)"
          :key="e.slug"
          data-test="snippet-row"
          role="button"
          tabindex="0"
          draggable="true"
          class="group relative flex h-10 cursor-pointer flex-col justify-center gap-0.5 px-2.5 hover:theme-bg-tertiary"
          :class="{ 'opacity-50': e.unreadable }"
          @click="open(e)"
          @keydown.enter.self="open(e)"
          @dragstart="onDragStart(e, $event)"
        >
          <span class="flex items-center gap-1.5 text-[12.5px] theme-text-primary">
            <span class="truncate">{{ e.name }}</span>
            <span
              v-if="e.fields"
              class="flex-none rounded px-1.5 text-[10px] theme-bg-tertiary theme-text-secondary"
              >{{ e.fields }} {{ e.fields === 1 ? 'field' : 'fields' }}</span
            >
          </span>
          <span class="truncate font-mono text-[10.5px] theme-text-muted">{{
            e.unreadable ? "can't be read" : e.firstLine
          }}</span>
          <span
            class="absolute right-2 top-2 hidden gap-1 group-hover:inline-flex group-focus-within:inline-flex"
          >
            <button
              data-test="snippet-insert"
              type="button"
              class="h-[22px] rounded-[5px] border theme-border px-2 text-[11px] theme-bg-secondary theme-text-secondary hover:theme-text-primary"
              @click.stop="insert(e)"
            >
              Insert <kbd class="font-mono text-[10px] theme-text-muted">↵</kbd>
            </button>
            <button
              data-test="snippet-run"
              type="button"
              :aria-label="`Run ${e.name}`"
              class="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] border theme-border theme-bg-secondary theme-text-secondary hover:theme-text-primary"
              @click.stop="emit('run', refOf(e))"
            >
              <Play class="h-2.5 w-2.5" />
            </button>
            <button
              data-test="snippet-more"
              type="button"
              :aria-label="`More for ${e.name}`"
              class="flex h-[22px] w-[22px] items-center justify-center rounded-[5px] border theme-border theme-bg-secondary theme-text-secondary hover:theme-text-primary"
              @click.stop="openMenu(e, $event)"
            >
              <MoreHorizontal class="h-3 w-3" />
            </button>
          </span>
        </div>

        <p
          v-if="s.listing.snippets.length === 0"
          class="m-0 px-3 py-1.5 text-[11px] theme-text-muted"
        >
          No snippets yet
        </p>
      </section>
    </div>

    <div class="border-t theme-border px-3 py-2 text-[11px] theme-text-muted">
      Drag to move · ⌥ drag to copy to the other scope
    </div>

    <BaseModal
      :open="!!menuFor"
      title="Snippet"
      size="xs"
      :anchor-el="menuAnchor"
      @close="menuFor = null"
    >
      <div v-if="menuFor" class="flex flex-col p-1.5 text-xs" role="menu">
        <button
          data-test="menu-rename"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
          @click="startNaming({ kind: 'rename', entry: menuFor })"
        >
          Rename…
        </button>
        <button
          v-if="menuFor.scope === 'global' ? !!projects.activeProject : true"
          data-test="menu-copy"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
          @click="copyToOther(menuFor)"
        >
          Copy to {{ menuFor.scope === 'project' ? 'Everywhere' : 'This project' }}
        </button>
        <button
          data-test="menu-reveal"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
          @click="reveal(menuFor)"
        >
          Reveal in Finder
        </button>
        <button
          data-test="menu-delete"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left text-error hover:theme-bg-hover"
          @click="remove(menuFor)"
        >
          Delete…
        </button>
      </div>
    </BaseModal>

    <BaseModal
      :open="!!folderMenu"
      title="Folder"
      size="xs"
      :anchor-el="folderAnchor"
      @close="folderMenu = null"
    >
      <div v-if="folderMenu" class="flex flex-col p-1.5 text-xs" role="menu">
        <button
          data-test="menu-folder-rename"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
          @click="
            startNaming({
              kind: 'renameFolder',
              scope: folderMenu.scope,
              slug: folderMenu.slug,
              name: folderMenu.name
            })
          "
        >
          Rename…
        </button>
        <button
          data-test="menu-folder-delete"
          type="button"
          role="menuitem"
          class="h-7 rounded px-2.5 text-left text-error hover:theme-bg-hover"
          @click="removeFolder"
        >
          Delete…
        </button>
      </div>
    </BaseModal>

    <BaseModal
      :open="newMenu"
      title="New"
      size="xs"
      :anchor-el="newAnchor"
      @close="newMenu = false"
    >
      <div class="flex flex-col p-1.5 text-xs" role="menu">
        <template v-for="opt in newOptions" :key="opt.id">
          <button
            :data-test="opt.id"
            type="button"
            role="menuitem"
            class="h-7 rounded px-2.5 text-left theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
            @click="startNaming({ kind: opt.kind, scope: opt.scope })"
          >
            {{ opt.label }}
          </button>
        </template>
      </div>
    </BaseModal>
  </div>
</template>

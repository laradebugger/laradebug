<script setup lang="ts">
import { ref, onMounted, onUnmounted, computed, watch, nextTick } from 'vue'
import { Download, RotateCcw, Loader2, Search, Sparkles, Wrench } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { parseReleaseNotes } from '@shared/releaseNotes'
import type { ReleaseChange, ReleaseNotes } from '@shared/types'
import type { UpdateStatus } from '../../../../preload/index'

// Update available: every version the update brings on the left, what the selected one brings on
// the right (Highlights / All changes). Notes are shown as text: no HTML from GitHub reaches the page
const show = ref(false)
const status = ref<UpdateStatus>({ state: 'idle' })
const current = ref('')

/** electron-updater gives notes as a string, or as a list of { version, note } */
function notesText(notes: unknown): string {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes.map((n) => (n && typeof n === 'object' ? String(n.note ?? '') : '')).join('\n\n')
  }
  return ''
}

const releases = computed<ReleaseNotes[]>(() => {
  if (status.value.releases?.length) return status.value.releases
  const info = status.value.info
  if (!info) return []
  return [parseReleaseNotes(info.version, info.releaseDate ?? null, notesText(info.releaseNotes))]
})
const newest = computed(() => releases.value[0]?.version ?? status.value.info?.version ?? '')
const selectedVersion = ref<string | null>(null)
const selected = computed(
  () => releases.value.find((r) => r.version === selectedVersion.value) ?? releases.value[0] ?? null
)

type Tab = 'highlights' | 'changes'
const tab = ref<Tab>('highlights')
const filter = ref('')
watch(
  selected,
  (r) => {
    tab.value = r && r.highlights.length ? 'highlights' : 'changes'
    filter.value = ''
  },
  { immediate: true }
)
const changeCount = computed(() =>
  selected.value ? selected.value.added.length + selected.value.fixed.length : 0
)
const matches = (c: ReleaseChange) => {
  const f = filter.value.trim().toLowerCase()
  return !f || `${c.scope ?? ''} ${c.text}`.toLowerCase().includes(f)
}
const groups = computed(() => {
  const r = selected.value
  if (!r) return []
  return [
    { label: 'New', icon: Sparkles, items: r.added.filter(matches) },
    { label: 'Fixed', icon: Wrench, items: r.fixed.filter(matches) }
  ].filter((g) => g.items.length)
})
const hasSections = computed(
  () => !!selected.value && (selected.value.highlights.length > 0 || changeCount.value > 0)
)

const dateLabel = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
const versionsLabel = computed(() => {
  const n = releases.value.length
  return `v${current.value} → v${newest.value} · ${n} ${n === 1 ? 'version' : 'versions'}`
})

const isDownloading = computed(() => status.value.state === 'downloading')
const isDownloaded = computed(() => status.value.state === 'downloaded')
const percent = computed(() => Math.round(status.value.progress?.percent ?? 0))
const totalMb = computed(() => Math.round((status.value.progress?.total ?? 0) / 1e6))

// One tab stop: the selected row. The arrows, Home and End move the selection and focus with it
const listEl = ref<HTMLElement | null>(null)
async function onListKeydown(e: KeyboardEvent): Promise<void> {
  const list = releases.value
  const i = list.findIndex((r) => r.version === selected.value?.version)
  const target =
    e.key === 'ArrowDown'
      ? i + 1
      : e.key === 'ArrowUp'
        ? i - 1
        : e.key === 'Home'
          ? 0
          : e.key === 'End'
            ? list.length - 1
            : null
  if (target === null) return
  e.preventDefault()
  const next = list[target]
  if (!next) return
  selectedVersion.value = next.version
  await nextTick()
  const row = listEl.value?.querySelectorAll<HTMLElement>('[data-test="update-version"]')[target]
  row?.focus()
  row?.scrollIntoView?.({ block: 'nearest' })
}

async function downloadUpdate(): Promise<void> {
  try {
    await window.electronAPI.updateDownload()
  } catch (error) {
    console.error('Failed to download update:', error)
  }
}
function installUpdate(): void {
  window.electronAPI.updateInstall()
}

let cleanup: (() => void) | null = null
// Opens once per offered version: the notes arriving later, or a check finding the same one again,
// never reopen a dialog the user put away with Later
let shownFor: string | null = null
onMounted(async () => {
  current.value = (await window.electronAPI.getAppInfo()).version
  cleanup = window.electronAPI.onUpdateStatus((s) => {
    status.value = s
    if (s.state === 'available' && s.info?.version !== shownFor) {
      shownFor = s.info?.version ?? null
      show.value = true
      selectedVersion.value = null
    }
  })
})
onUnmounted(() => cleanup?.())
</script>

<template>
  <BaseModal :open="show" title="Update available" size="update" @close="show = false">
    <template #header>
      <span class="truncate font-mono text-[11px] theme-text-muted">{{ versionsLabel }}</span>
    </template>
    <div class="flex h-full min-h-0">
      <div class="flex w-[190px] flex-none flex-col border-r theme-border p-2 theme-bg-primary">
        <div
          class="px-1 pb-1.5 pt-0.5 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
        >
          What you get
        </div>
        <div
          ref="listEl"
          data-test="update-versions"
          class="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
          role="listbox"
          aria-label="Versions"
          @keydown="onListKeydown"
        >
          <button
            v-for="(r, i) in releases"
            :key="r.version"
            data-test="update-version"
            type="button"
            role="option"
            :tabindex="r.version === selected?.version ? 0 : -1"
            :aria-selected="r.version === selected?.version"
            class="flex flex-col gap-0.5 rounded-[5px] px-3 py-2 text-left"
            :class="
              r.version === selected?.version
                ? 'update-on theme-bg-tertiary'
                : 'hover:theme-bg-hover'
            "
            @click="selectedVersion = r.version"
          >
            <span
              class="font-mono text-xs"
              :class="i === 0 ? 'theme-accent font-semibold' : 'theme-text-secondary'"
              >v{{ r.version }}</span
            >
            <span class="text-[10.5px] theme-text-muted"
              >{{ dateLabel(r.date) }}{{ r.date ? ' · ' : ''
              }}{{ i === 0 ? 'new' : 'skipped' }}</span
            >
          </button>
        </div>
        <div
          data-test="update-current"
          class="flex-none px-1 pt-2 font-mono text-[11px] theme-text-muted"
        >
          you have v{{ current }}
        </div>
      </div>

      <div class="flex min-w-0 flex-1 flex-col">
        <div class="flex items-end gap-1 border-b theme-border px-4">
          <button
            data-test="tab-highlights"
            type="button"
            class="h-[30px] px-3 text-xs"
            :class="
              tab === 'highlights'
                ? 'tab-on theme-text-primary'
                : 'theme-text-muted hover:theme-text-primary'
            "
            @click="tab = 'highlights'"
          >
            Highlights
          </button>
          <button
            data-test="tab-changes"
            type="button"
            class="flex h-[30px] items-center gap-1.5 px-3 text-xs"
            :class="
              tab === 'changes'
                ? 'tab-on theme-text-primary'
                : 'theme-text-muted hover:theme-text-primary'
            "
            @click="tab = 'changes'"
          >
            All changes
            <span class="rounded px-1.5 text-[10.5px] theme-bg-tertiary theme-text-secondary">{{
              changeCount
            }}</span>
          </button>
          <label
            v-if="tab === 'changes' && changeCount > 0"
            class="mb-[5px] ml-auto flex h-6 w-[180px] items-center gap-1.5 rounded-[5px] border theme-border px-2"
          >
            <Search class="h-3 w-3 flex-none theme-text-muted" />
            <input
              v-model="filter"
              data-test="update-filter"
              type="text"
              aria-label="Filter changes"
              placeholder="Filter changes"
              class="input-bare min-w-0 flex-1 bg-transparent text-[11px] theme-text-primary placeholder:theme-text-muted"
            />
          </label>
        </div>

        <div class="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          <template v-if="selected && !hasSections">
            <p
              v-if="selected.text"
              data-test="update-text"
              class="m-0 whitespace-pre-wrap py-2 text-[12.5px] leading-relaxed theme-text-secondary"
            >
              {{ selected.text }}
            </p>
            <p v-else class="m-0 py-6 text-center text-xs theme-text-muted">
              No notes for this version
            </p>
          </template>
          <template v-else-if="tab === 'highlights'">
            <div
              v-for="(h, i) in selected?.highlights ?? []"
              :key="i"
              data-test="update-highlight"
              class="flex gap-2.5 border-b py-2 text-[12.5px] leading-relaxed theme-text-primary border-[color-mix(in_srgb,var(--border-color)_60%,transparent)]"
            >
              <span class="mt-[7px] h-[5px] w-[5px] flex-none rounded-full theme-accent-bg"></span>
              <span>{{ h }}</span>
            </div>
            <p
              v-if="!selected?.highlights.length"
              class="m-0 py-6 text-center text-xs theme-text-muted"
            >
              No highlights for this version
            </p>
          </template>
          <template v-else>
            <div v-for="g in groups" :key="g.label">
              <div
                class="flex items-center gap-2 pb-1 pt-2.5 text-[10px] font-medium uppercase tracking-[.1em] theme-text-muted"
              >
                <component :is="g.icon" class="h-3 w-3" />{{ g.label }}
              </div>
              <div
                v-for="(c, i) in g.items"
                :key="i"
                data-test="update-change"
                class="flex gap-2 py-[3px] text-xs leading-relaxed theme-text-secondary"
              >
                <span
                  class="w-[70px] flex-none truncate font-mono text-[10.5px] theme-text-muted"
                  >{{ c.scope ?? '' }}</span
                >
                <span>{{ c.text }}</span>
              </div>
            </div>
            <p v-if="!groups.length" class="m-0 py-6 text-center text-xs theme-text-muted">
              No change matches
            </p>
          </template>
        </div>
      </div>
    </div>

    <template #footer>
      <button
        type="button"
        class="h-6 rounded-[5px] px-2.5 text-[11px] theme-text-muted hover:theme-text-primary"
        @click="show = false"
      >
        Later
      </button>
      <span v-if="isDownloading" class="mx-3 flex min-w-0 flex-1 flex-col gap-1">
        <span class="flex items-center gap-1.5 text-[11px] theme-text-muted">
          <Loader2 v-if="percent === 0" class="h-3 w-3 animate-spin" />
          Downloading · {{ percent }}%{{ totalMb ? ` of ${totalMb} MB` : '' }}
        </span>
        <span class="h-1 overflow-hidden rounded-full theme-bg-tertiary">
          <span
            class="block h-full theme-accent-bg transition-all"
            :style="{ width: `${percent}%` }"
          ></span>
        </span>
      </span>
      <span v-else class="flex-1"></span>
      <button
        v-if="!isDownloading && !isDownloaded"
        data-test="update-download"
        type="button"
        class="inline-flex h-6 items-center gap-1.5 rounded-[5px] px-3 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="downloadUpdate"
      >
        <Download class="h-3.5 w-3.5" /> Download
      </button>
      <button
        v-if="isDownloaded"
        data-test="update-install"
        type="button"
        class="inline-flex h-6 items-center gap-1.5 rounded-[5px] px-3 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="installUpdate"
      >
        <RotateCcw class="h-3.5 w-3.5" /> Restart and update
      </button>
    </template>
  </BaseModal>
</template>

<style scoped>
.update-on {
  box-shadow: inset 2px 0 0 var(--accent-color);
}
/* The active tab's line: an inset shadow, since the global button reset drops borders */
.tab-on {
  box-shadow: inset 0 -2px 0 var(--accent-color);
}
</style>

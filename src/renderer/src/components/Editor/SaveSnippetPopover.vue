<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { nameFromSlug, slugify } from '@shared/snippets'
import type { SnippetRef, SnippetScope } from '@shared/types'
import BaseModal from '../UI/BaseModal.vue'
import { useSnippetsStore } from '../../stores/snippetsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { notify } from '../../stores/noticeStore'

// Save as snippet: name, where (this project / everywhere), folder; ↵ saves, a clash keeps it open
const props = defineProps<{ open: boolean; code: string; anchorEl: HTMLElement | null }>()
const emit = defineEmits<{ close: []; saved: [ref: SnippetRef] }>()

const NEW = '__new__'
const store = useSnippetsStore()
const projects = useProjectStore()
const files = useFileStore()

const where = ref<SnippetScope>('global')
const folderChoice = ref('')
const newFolder = ref('')
const name = ref('')
const error = ref<string | null>(null)
const saving = ref(false)
const nameEl = ref<HTMLInputElement | null>(null)

const hasProject = computed(() => !!projects.activeProject)
const folders = computed(() => (where.value === 'project' ? store.project : store.global).folders)
const folder = computed<string | null>(() => {
  if (folderChoice.value === NEW) return slugify(newFolder.value) || null
  return folderChoice.value || null
})
const slug = computed(() => slugify(name.value))
const path = computed(() => `${folder.value ? `${folder.value}/` : ''}${slug.value || '…'}.php`)

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    where.value = hasProject.value ? 'project' : 'global'
    folderChoice.value = ''
    newFolder.value = ''
    name.value = ''
    error.value = null
    await store.refresh()
    await nextTick()
    nameEl.value?.focus()
  },
  { immediate: true }
)
watch(where, () => (folderChoice.value = ''))

async function save(): Promise<void> {
  if (saving.value) return
  if (!slug.value) {
    error.value = 'A name needs a letter or a digit'
    return
  }
  if (folderChoice.value === NEW && !slugify(newFolder.value)) {
    error.value = 'A folder name needs a letter or a digit'
    return
  }
  const ref: SnippetRef =
    where.value === 'project'
      ? {
          scope: 'project',
          projectId: projects.activeProject?.id,
          folder: folder.value,
          slug: slug.value
        }
      : { scope: 'global', folder: folder.value, slug: slug.value }
  saving.value = true
  try {
    await window.electronAPI.snippetsWrite(ref, props.code, true)
  } catch (e) {
    error.value = store.errorText(e)
    return
  } finally {
    saving.value = false
  }
  void store.refresh()
  const place = ref.folder
    ? nameFromSlug(ref.folder)
    : where.value === 'project'
      ? 'This project'
      : 'Everywhere'
  notify({
    kind: 'success',
    message: `Saved to ${place}`,
    action: { label: 'Open', run: () => files.openSnippet(ref) }
  })
  emit('saved', ref)
  emit('close')
}

function onNameKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter') {
    e.preventDefault()
    void save()
  }
}
</script>

<template>
  <BaseModal
    :open="open"
    title="Save as snippet"
    size="sm"
    :anchor-el="anchorEl"
    @close="emit('close')"
    @confirm="save"
  >
    <div data-test="save-snippet" class="flex flex-col gap-2.5 p-3 text-xs">
      <pre
        data-test="save-snippet-code"
        class="m-0 max-h-[54px] overflow-hidden rounded-[5px] border theme-border px-2 py-1.5 font-mono text-[11px] leading-[17px] theme-bg-primary theme-text-secondary"
        >{{ code }}</pre
      >
      <label class="flex flex-col gap-1">
        <span class="text-[11px] theme-text-muted">Name</span>
        <input
          ref="nameEl"
          v-model="name"
          data-test="snippet-name"
          type="text"
          spellcheck="false"
          placeholder="Failed deployments"
          class="h-7 rounded-[5px] border border-[var(--accent-color)] px-2.5 text-xs theme-bg-primary theme-text-primary"
          @input="error = null"
          @keydown="onNameKeydown"
        />
      </label>
      <div class="flex gap-2.5">
        <div class="flex flex-1 flex-col gap-1">
          <span class="text-[11px] theme-text-muted">Where</span>
          <span class="flex overflow-hidden rounded border theme-border text-[11px]">
            <button
              v-if="hasProject"
              data-test="where-project"
              type="button"
              :aria-pressed="where === 'project' ? 'true' : 'false'"
              class="flex-1 py-1"
              :class="where === 'project' ? 'theme-accent-bg font-semibold' : 'theme-text-muted'"
              :style="where === 'project' ? { color: 'var(--accent-text)' } : {}"
              @click="where = 'project'"
            >
              This project
            </button>
            <button
              data-test="where-global"
              type="button"
              :aria-pressed="where === 'global' ? 'true' : 'false'"
              class="flex-1 py-1"
              :class="where === 'global' ? 'theme-accent-bg font-semibold' : 'theme-text-muted'"
              :style="where === 'global' ? { color: 'var(--accent-text)' } : {}"
              @click="where = 'global'"
            >
              Everywhere
            </button>
          </span>
        </div>
        <label class="flex flex-1 flex-col gap-1">
          <span class="text-[11px] theme-text-muted">Folder</span>
          <select
            v-model="folderChoice"
            data-test="snippet-folder"
            class="h-[26px] rounded-[5px] border theme-edge px-1.5 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
          >
            <option value="">No folder</option>
            <option v-for="f in folders" :key="f.slug" :value="f.slug">{{ f.name }}</option>
            <option :value="NEW">New folder…</option>
          </select>
        </label>
      </div>
      <input
        v-if="folderChoice === NEW"
        v-model="newFolder"
        data-test="snippet-new-folder"
        type="text"
        aria-label="New folder name"
        placeholder="Folder name"
        spellcheck="false"
        class="h-[26px] rounded-[5px] border theme-edge px-2 text-xs theme-bg-primary theme-text-primary focus:theme-edge-focus"
      />
      <p class="m-0 text-[11px] leading-snug theme-text-muted">
        Make a value fillable on insert: select it and press
        <kbd class="font-mono theme-text-secondary">⌥⌘F</kbd>, or write
        <span class="font-mono theme-text-secondary">${1:value}</span>.
      </p>
      <p v-if="error" data-test="snippet-error" class="m-0 text-[11px] text-error">{{ error }}</p>
    </div>
    <template #footer>
      <span
        data-test="snippet-path"
        class="mr-auto truncate font-mono text-[11px] theme-text-muted"
      >
        {{ path }}
      </span>
      <button
        type="button"
        class="h-6 rounded-[5px] px-2.5 text-[11px] theme-text-muted hover:theme-text-primary"
        @click="emit('close')"
      >
        Cancel
      </button>
      <button
        data-test="snippet-save"
        type="button"
        class="h-6 rounded-[5px] px-3 text-[11px] font-semibold theme-accent-bg disabled:opacity-40"
        :style="{ color: 'var(--accent-text)' }"
        :disabled="saving"
        @click="save"
      >
        Save <span class="font-mono font-normal opacity-60">↵</span>
      </button>
    </template>
  </BaseModal>
</template>

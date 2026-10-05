<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Terminal, Play, FileCode, Globe, Wrench, Check, Pencil, X } from 'lucide-vue-next'
import type { ToolRequest } from '@shared/types'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useHttpStore } from '../../stores/httpStore'
import { diffLines, hunks, diffStats, type Hunk } from '../../utils/diff'
import { highlightCode } from '../../assistant/markdown'
import { classify } from '../../assistant/toolGroup'

// One tool call waiting for the user: an edit as a diff, a run as its code, Allow / Deny — the
// first card of the queue; ⌘↵ and ⎋ reach it through `primary()` and the panel
const props = defineProps<{ request: ToolRequest; queued: number }>()
const emit = defineEmits<{
  allow: [always: boolean]
  deny: []
  run: []
  editFirst: []
}>()

const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const httpStore = useHttpStore()

const input = computed(() => props.request.input)
const str = (key: string): string =>
  typeof input.value[key] === 'string' ? (input.value[key] as string) : ''
const isRun = computed(() => props.request.kind === 'run')
const isEdit = computed(() => classify(props.request.toolName) === 'edit')
const isBash = computed(() => props.request.toolName === 'Bash')
const isFetch = computed(
  () => props.request.toolName === 'WebFetch' || props.request.toolName === 'WebSearch'
)

const icon = computed(() => {
  if (isRun.value || isBash.value) return Terminal
  if (isEdit.value) return FileCode
  if (isFetch.value) return Globe
  return Wrench
})

const root = computed(() => props.request.projectPath ?? projectStore.activeProject?.path ?? '')
const file = computed(() => str('file_path') || str('notebook_path'))
const relativeFile = computed(() =>
  root.value && file.value.startsWith(`${root.value}/`)
    ? file.value.slice(root.value.length + 1)
    : file.value
)

// The diff: Edit and MultiEdit from their strings, Write against the file as it is on disk.
// The model's input is not trusted to be well-formed: anything that is not a string reads as ''
const asText = (v: unknown): string => (typeof v === 'string' ? v : '')
const edits = computed<{ old_string: string; new_string: string }[]>(() => {
  if (props.request.toolName === 'MultiEdit' && Array.isArray(input.value.edits)) {
    return (input.value.edits as unknown[]).map((e) => {
      const edit = e && typeof e === 'object' ? (e as Record<string, unknown>) : {}
      return { old_string: asText(edit.old_string), new_string: asText(edit.new_string) }
    })
  }
  if (props.request.toolName === 'Edit') {
    return [{ old_string: str('old_string'), new_string: str('new_string') }]
  }
  return []
})
const writeBase = ref<string | null>(null) // the current file for a Write; null = new file
const writeLoaded = ref(false)
watch(
  () => [props.request.id, props.request.toolName] as const,
  async () => {
    writeBase.value = null
    writeLoaded.value = props.request.toolName !== 'Write'
    if (props.request.toolName !== 'Write' || !file.value) return
    try {
      const read = await window.electronAPI.readFile(file.value)
      writeBase.value = read.editable ? read.content : null
    } catch {
      writeBase.value = null
    }
    writeLoaded.value = true
  },
  { immediate: true }
)
const newFile = computed(
  () => props.request.toolName === 'Write' && writeLoaded.value && writeBase.value === null
)
const diffs = computed<Hunk[][]>(() => {
  if (props.request.toolName === 'Write') {
    if (!writeLoaded.value) return []
    const lines = diffLines(writeBase.value ?? '', str('content'))
    // A new file: its first 40 lines as additions
    return [newFile.value ? [{ header: '', lines: lines.slice(0, 40) }] : hunks(lines)]
  }
  return edits.value.map((e) => hunks(diffLines(e.old_string, e.new_string)))
})
const stats = computed(() => {
  let added = 0
  let removed = 0
  const all =
    props.request.toolName === 'Write'
      ? [diffLines(writeBase.value ?? '', str('content'))]
      : edits.value.map((e) => diffLines(e.old_string, e.new_string))
  for (const d of all) {
    const s = diffStats(d)
    added += s.added
    removed += s.removed
  }
  return { added, removed }
})

// What a run will capture, from the two switches — of the project the request is about
const captures = computed(() => {
  const project = props.request.projectPath
    ? projectStore.projects.find((p) => p.path === props.request.projectPath)
    : projectStore.activeProject
  const sql = (project && sessionStore.getSession(project.id)?.captureSql) ?? false
  const http = httpStore.isEnabled
  if (sql && http) return 'captures on'
  if (sql) return 'captures: queries only'
  if (http) return 'captures: requests only'
  return 'captures off'
})
const code = computed(() => highlightCode(str('code'), 'php'))

const title = computed(() => {
  if (isRun.value) return 'Run in Tinker'
  if (isEdit.value) return `${props.request.toolName} ${relativeFile.value}`
  return props.request.description
})
const alwaysLabel = computed(() => (isEdit.value ? 'Always for edits' : 'Always this session'))
const other = computed(() => JSON.stringify(input.value, null, 2))

/** ⌘↵: what the accent button does */
function primary(): void {
  if (isRun.value) emit('run')
  else emit('allow', false)
}
defineExpose({ primary })
</script>

<template>
  <div
    data-test="tool-card"
    class="tool-card rounded-lg border theme-border theme-bg-primary text-[12px] theme-text-primary"
  >
    <div class="flex h-8 items-center gap-2 px-3">
      <component :is="icon" class="h-3.5 w-3.5 flex-none theme-accent" />
      <span data-test="card-title" class="min-w-0 truncate font-medium">
        {{ title }}<span v-if="newFile" class="theme-text-muted"> · new file</span>
      </span>
      <span v-if="isEdit" data-test="card-stats" class="flex-none font-mono text-[11px]">
        <span class="text-success">+{{ stats.added }}</span>
        <span class="text-error"> −{{ stats.removed }}</span>
      </span>
      <span v-if="isRun" data-test="card-captures" class="flex-none text-[11px] theme-text-muted">{{
        captures
      }}</span>
      <span
        data-test="card-state"
        class="ml-auto flex-none text-[10px] uppercase tracking-[.08em] theme-text-muted"
        >waiting</span
      >
    </div>

    <!-- What the model wants to do -->
    <div class="border-t theme-border">
      <pre
        v-if="isRun"
        data-test="card-code"
        class="m-0 max-h-64 overflow-auto px-3 py-2 font-mono text-[11.5px] leading-[18px]"
      ><code class="hljs" v-html="code"></code></pre>
      <template v-else-if="isBash">
        <p v-if="str('description')" class="px-3 pt-2 text-[11px] theme-text-muted">
          {{ str('description') }}
        </p>
        <pre
          data-test="card-code"
          class="m-0 overflow-x-auto px-3 py-2 font-mono text-[11.5px] leading-[18px]"
          >{{ str('command') }}</pre
        >
      </template>
      <div v-else-if="isEdit" class="max-h-80 overflow-auto font-mono text-[11px] leading-[18px]">
        <template v-for="(fileHunks, e) in diffs" :key="e">
          <div v-for="(hunk, h) in fileHunks" :key="h">
            <div
              v-if="hunk.header"
              data-test="diff-hunk"
              class="px-3 py-0.5 theme-text-muted theme-bg-secondary"
            >
              {{ hunk.header }}
            </div>
            <div
              v-for="(line, l) in hunk.lines"
              :key="l"
              class="flex whitespace-pre"
              :class="{ 'diff-add': line.kind === 'add', 'diff-del': line.kind === 'del' }"
            >
              <span class="w-6 flex-none select-none text-center theme-text-muted">{{
                line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ''
              }}</span>
              <span
                :data-test="
                  line.kind === 'add' ? 'diff-add' : line.kind === 'del' ? 'diff-del' : 'diff-same'
                "
                class="min-w-0 flex-1 pr-3"
                >{{ line.text }}</span
              >
            </div>
          </div>
        </template>
        <p v-if="diffs.every((d) => d.length === 0)" class="px-3 py-2 theme-text-muted">
          No change
        </p>
      </div>
      <p v-else-if="isFetch" class="break-all px-3 py-2 font-mono text-[11px] theme-text-secondary">
        {{ str('url') || str('query') }}
      </p>
      <pre
        v-else
        class="m-0 max-h-64 overflow-auto px-3 py-2 font-mono text-[11px] theme-text-secondary"
        >{{ other }}</pre
      >
    </div>

    <div class="flex flex-wrap items-center gap-1.5 border-t theme-border px-3 py-2">
      <button
        v-if="isRun"
        data-test="run"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2.5 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="emit('run')"
      >
        <Play class="h-3 w-3" /> Run code <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
      <button
        v-else
        data-test="allow"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded px-2.5 text-[11px] font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="emit('allow', false)"
      >
        <Check class="h-3 w-3" /> Allow <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
      <button
        v-if="isRun"
        data-test="edit-first"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 text-[11px] theme-text-secondary hover:theme-text-primary"
        title="Put the code in the editor and run it yourself"
        @click="emit('editFirst')"
      >
        <Pencil class="h-3 w-3" /> Edit first
      </button>
      <button
        v-if="!isRun && request.canAlwaysAllow"
        data-test="always"
        type="button"
        class="flex h-6 items-center rounded border theme-border px-2.5 text-[11px] theme-text-secondary hover:theme-text-primary"
        @click="emit('allow', true)"
      >
        {{ alwaysLabel }}
      </button>
      <button
        data-test="deny"
        type="button"
        class="flex h-6 items-center gap-1.5 rounded border theme-border px-2.5 text-[11px] theme-text-muted hover:text-error"
        @click="emit('deny')"
      >
        <X class="h-3 w-3" /> Deny <kbd class="font-mono text-[10px] opacity-60">⎋</kbd>
      </button>
      <span v-if="queued > 0" data-test="card-queued" class="ml-auto text-[11px] theme-text-muted"
        >{{ queued }} more waiting</span
      >
    </div>
  </div>
</template>

<style>
.tool-card .diff-add {
  background: color-mix(in srgb, var(--success-color) 10%, transparent);
  color: var(--success-color);
}
.tool-card .diff-del {
  background: color-mix(in srgb, var(--error-color) 10%, transparent);
  color: var(--error-color);
}
</style>

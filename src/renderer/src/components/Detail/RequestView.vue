<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { Copy, Play, Search } from 'lucide-vue-next'
import type { HttpRequest, ValueNode } from '@shared/types'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useTinker } from '../../composables/useTinker'
import { useConfirm } from '../../composables/useConfirm'
import { notify } from '../../stores/noticeStore'
import { tryParseDataOnly } from '../../utils/bodySniffer'
import { buildCurl, buildReplayCode } from '../../utils/replay'
import { formatBytes, fromJson } from '../../utils/valueTree'
import { escapeHtml } from '../../utils/highlight'
import { useSettingsStore } from '../../stores/settingsStore'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import ValueTree from './ValueTree.vue'

// One captured outgoing request: what was sent, timing, the response body, replay
const props = defineProps<{ request: HttpRequest }>()
const projectStore = useProjectStore()
const sessionStore = useSessionStore()
const tinker = useTinker()
const confirm = useConfirm()
const settingsStore = useSettingsStore()

// The query string as pairs, and where in the code the call was made (the runner's origin)
const queryParams = computed<[string, string][]>(() => {
  try {
    return [...new URL(props.request.url).searchParams.entries()]
  } catch {
    return []
  }
})

type BodyView = 'tree' | 'raw' | 'pretty'
const bodyView = ref<BodyView>('tree')

// Laravel reports header values as arrays; show them as one string
function headerText(value: unknown): string {
  return Array.isArray(value) ? value.join(', ') : String(value ?? '')
}

// Shown redacted; copy and cURL keep the real value
const SECRET = /^(authorization|cookie|x-api-key)$/i
function shown(name: string, value: unknown): string {
  return SECRET.test(name) ? '•••••••• redacted' : headerText(value)
}

const parsedBody = computed(() =>
  props.request.responseBody ? tryParseDataOnly(props.request.responseBody) : null
)
const maxItems = computed(
  () => (settingsStore.settings.valueCapture ?? DEFAULT_VALUE_CAPTURE).maxItems
)
const bodyTree = computed<ValueNode | null>(() =>
  parsedBody.value === null ? null : fromJson(parsedBody.value, maxItems.value)
)
const prettyBody = computed(() =>
  parsedBody.value === null
    ? (props.request.responseBody ?? '')
    : JSON.stringify(parsedBody.value, null, 2)
)
// Find in body: while a query is typed the body shows as text with the matches marked
const find = ref('')
const findText = computed(() =>
  bodyView.value === 'raw' ? (props.request.responseBody ?? '') : prettyBody.value
)
const matchCount = computed(() => {
  const q = find.value.trim().toLowerCase()
  if (!q) return 0
  return findText.value.toLowerCase().split(q).length - 1
})
const foundHtml = computed(() => {
  const q = find.value.trim()
  const text = findText.value
  if (!q) return escapeHtml(text)
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
  const matches = text.match(re) ?? []
  return text
    .split(re)
    .map(
      (part, i) =>
        (i === 0 ? '' : `<mark>${escapeHtml(matches[i - 1] ?? q)}</mark>`) + escapeHtml(part)
    )
    .join('')
})
const bodySize = computed(
  () => props.request.responseBodySize ?? props.request.responseBody?.length ?? 0
)
const cutNote = computed(() =>
  props.request.responseBodySize
    ? `first ${formatBytes(props.request.responseBody?.length ?? 0)} of ${formatBytes(props.request.responseBodySize)}`
    : null
)
// A request body over 1 MB arrived cut: replaying or copying it would send the wrong payload
const requestCut = computed(() =>
  props.request.requestBodySize
    ? `first ${formatBytes(props.request.requestBody?.length ?? 0)} of ${formatBytes(props.request.requestBodySize)}`
    : null
)
const cannotResend = computed(() =>
  requestCut.value
    ? `The request body was cut (${requestCut.value}); the full request cannot be rebuilt`
    : ''
)
const contentType = computed(() => {
  const raw =
    props.request.responseHeaders['content-type'] ?? props.request.responseHeaders['Content-Type']
  return raw === undefined ? 'unknown type' : headerText(raw)
})

watch(
  parsedBody,
  (p) => {
    if (p === null) bodyView.value = 'raw'
  },
  { immediate: true }
)

const timing = computed(() => {
  const t = props.request.timing
  if (!t) return null
  const total = Math.max(1, t.dns + t.connect + t.tls + t.wait + t.download)
  return (['dns', 'connect', 'tls', 'wait', 'download'] as const).map((k) => ({
    k,
    ms: t[k],
    pct: (t[k] / total) * 100
  }))
})

const statusClass = computed(() =>
  props.request.statusCode && props.request.statusCode < 400
    ? 'text-[var(--success-color)]'
    : 'text-[var(--error-color)]'
)

async function copy(text: string): Promise<void> {
  await navigator.clipboard.writeText(text)
  notify({ kind: 'success', scope: 'output', message: 'Copied' })
}

// Replay is visible code: the call goes into the editor, then runs
async function replay(): Promise<void> {
  const project = projectStore.activeProject
  if (!project) return
  const current = sessionStore.getSession(project.id)?.code ?? ''
  if (
    current.trim() &&
    !(await confirm.ask({
      title: 'Replace the code?',
      message: 'Replay puts the request call in the editor in place of what is there.',
      confirmLabel: 'Replace'
    }))
  ) {
    return
  }
  sessionStore.updateCode(project.id, buildReplayCode(props.request))
  try {
    await tinker.execute(project.id)
  } catch (error) {
    notify({
      kind: 'error',
      scope: 'output',
      message: `Replay did not run: ${error instanceof Error ? error.message : String(error)}`
    })
  }
}
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="grid min-h-0 flex-1 grid-cols-[380px_minmax(0,1fr)]">
      <div class="min-h-0 overflow-auto border-r theme-border p-3 font-mono text-xs">
        <div class="mb-3 flex items-center gap-2">
          <span class="font-medium text-[var(--info-color)]">{{ request.method }}</span>
          <span class="break-all theme-text-primary">{{ request.url }}</span>
        </div>
        <div class="mb-3 flex items-center gap-3 theme-text-muted">
          <span :class="statusClass">{{ request.statusCode ?? request.error ?? '—' }}</span>
          <span v-if="request.duration !== null">{{ request.duration }} ms</span>
          <span>{{ formatBytes(bodySize) }}</span>
        </div>
        <h3 class="mb-1 text-[10px] font-medium uppercase tracking-[.08em] theme-text-muted">
          Headers
        </h3>
        <div v-for="(v, k) in request.requestHeaders" :key="k" class="leading-[22px]">
          <span class="theme-text-muted">{{ k }}</span> {{ shown(String(k), v) }}
        </div>
        <h3 class="mb-1 mt-3 text-[10px] font-medium uppercase tracking-[.08em] theme-text-muted">
          Query
        </h3>
        <div data-test="query-params" class="leading-[22px]">
          <template v-if="queryParams.length">
            <div v-for="[k, v] in queryParams" :key="k">
              <span class="theme-text-muted">{{ k }}</span> {{ v }}
            </div>
          </template>
          <span v-else class="theme-text-muted">none</span>
        </div>
        <h3 class="mb-1 mt-3 text-[10px] font-medium uppercase tracking-[.08em] theme-text-muted">
          Body
        </h3>
        <div v-if="requestCut" class="mb-1 text-[var(--warning-color)]">{{ requestCut }}</div>
        <pre
          v-if="request.requestBody"
          class="m-0 whitespace-pre-wrap break-all theme-text-secondary"
          >{{ request.requestBody }}</pre
        >
        <div v-else class="theme-text-muted">none</div>
        <template v-if="request.origin">
          <h3 class="mb-1 mt-3 text-[10px] font-medium uppercase tracking-[.08em] theme-text-muted">
            Called from
          </h3>
          <div data-test="called-from" class="leading-[22px]">
            <span class="theme-accent">your code:{{ request.origin.line }}</span>
            <span v-if="request.origin.block !== null" class="theme-text-muted">
              · result #{{ request.origin.block }}</span
            >
          </div>
        </template>
        <template v-if="timing">
          <h3 class="mb-1 mt-3 text-[10px] font-medium uppercase tracking-[.08em] theme-text-muted">
            Timing
          </h3>
          <div v-for="seg in timing" :key="seg.k" class="flex h-[22px] items-center gap-2">
            <span class="w-16 theme-text-muted">{{ seg.k }}</span>
            <span
              data-test="timing-bar"
              class="h-1.5 rounded-sm"
              :class="seg.k === 'wait' ? 'bg-[var(--info-color)]' : 'theme-bg-active'"
              :style="{ width: `${Math.max(2, seg.pct)}%`, maxWidth: '160px' }"
            />
            <span class="theme-text-muted">{{ seg.ms }} ms</span>
          </div>
        </template>
      </div>
      <div class="flex min-h-0 flex-col">
        <div
          class="flex h-7 flex-none items-center gap-3 border-b theme-border px-3 text-[10px] uppercase tracking-[.08em] theme-text-muted"
        >
          <span>Response · {{ contentType }}</span>
          <span v-if="cutNote">{{ cutNote }}</span>
          <label
            class="ml-auto flex h-5 items-center gap-1.5 rounded border theme-border px-1.5 normal-case tracking-normal theme-bg-primary"
          >
            <Search class="h-3 w-3 flex-none" />
            <input
              v-model="find"
              data-test="find-in-body"
              type="text"
              placeholder="Find in body…"
              class="w-28 bg-transparent text-[11px] theme-text-primary placeholder:theme-text-muted focus:outline-none"
            />
            <span v-if="find.trim()" data-test="find-count" class="text-[10px] theme-text-muted">{{
              matchCount === 0 ? 'no match' : `${matchCount} match${matchCount === 1 ? '' : 'es'}`
            }}</span>
          </label>
          <span class="flex gap-2 normal-case tracking-normal">
            <button
              v-for="v in ['tree', 'raw', 'pretty'] as const"
              :key="v"
              type="button"
              class="capitalize disabled:opacity-40"
              :class="bodyView === v ? 'theme-text-primary' : 'hover:theme-text-primary'"
              :disabled="v !== 'raw' && !parsedBody"
              @click="bodyView = v"
            >
              {{ v }}
            </button>
          </span>
        </div>
        <div class="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs">
          <details class="mb-3" :open="Object.keys(request.responseHeaders).length <= 8">
            <summary class="cursor-pointer text-[10px] uppercase tracking-[.08em] theme-text-muted">
              Headers ({{ Object.keys(request.responseHeaders).length }})
            </summary>
            <div v-for="(v, k) in request.responseHeaders" :key="k" class="leading-[22px]">
              <span class="theme-text-muted">{{ k }}</span> {{ shown(String(k), v) }}
            </div>
          </details>
          <pre
            v-if="find.trim()"
            class="m-0 whitespace-pre-wrap break-all theme-text-primary"
            v-html="foundHtml"
          ></pre>
          <ValueTree v-else-if="bodyView === 'tree' && bodyTree" :node="bodyTree" :open="true" />
          <pre v-else class="m-0 whitespace-pre-wrap break-all theme-text-primary">{{
            bodyView === 'pretty' ? prettyBody : (request.responseBody ?? '')
          }}</pre>
        </div>
      </div>
    </div>
    <div class="flex h-9 flex-none items-center gap-1.5 border-t theme-border px-3 text-[11px]">
      <button
        type="button"
        class="flex items-center gap-1 rounded border theme-border px-2 py-1 theme-text-secondary hover:theme-bg-hover hover:theme-text-primary"
        @click="copy(request.responseBody ?? '')"
      >
        <Copy class="h-3 w-3" />
        Copy body
      </button>
      <button
        data-test="copy-curl"
        type="button"
        class="rounded border theme-border px-2 py-1 theme-text-secondary hover:theme-bg-hover hover:theme-text-primary disabled:opacity-40"
        :disabled="!!requestCut"
        :title="cannotResend"
        @click="copy(buildCurl(request))"
      >
        Copy as cURL
      </button>
      <button
        type="button"
        class="rounded border theme-border px-2 py-1 theme-text-secondary hover:theme-bg-hover hover:theme-text-primary disabled:opacity-40"
        :disabled="!!requestCut"
        :title="cannotResend"
        @click="copy(buildReplayCode(request))"
      >
        Copy as Http::…
      </button>
      <button
        data-test="replay"
        type="button"
        class="ml-auto flex items-center gap-1 rounded theme-accent-bg px-2.5 py-1 font-medium disabled:opacity-40"
        :style="{ color: 'var(--accent-text)' }"
        :disabled="!!requestCut"
        :title="cannotResend"
        @click="replay"
      >
        <Play class="h-3 w-3" />
        Replay
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import { Trash2, ChevronRight, ChevronDown, Search, Maximize2 } from 'lucide-vue-next'
import type { RunOrigin } from '@shared/types'
import { useHttpStore, type HttpRequest } from '../../stores/httpStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useMosaicStore } from '../../stores/mosaicStore'
import { originMatches } from '../../utils/hoverTrace'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { sniffBodyFormat } from '../../utils/bodySniffer'
import { formatBytes } from '../../utils/valueTree'
import { notify } from '../../stores/noticeStore'
import MosaicPanel from './MosaicPanel.vue'
import TraceChip from './TraceChip.vue'
import AskButton from '../Assistant/AskButton.vue'
import { requestAttachment } from '../../assistant/context'

// Outgoing requests the runner captured, kept across runs until cleared; chips lead back to the result that sent them
const httpStore = useHttpStore()
const { pushDetailModal } = useModalStack()
const mosaic = useMosaicStore()
const projectStore = useProjectStore()
const sessionStore = useSessionStore()

const rootRef = ref<HTMLDivElement | null>(null)

const requests = computed(() => httpStore.requests)
const expandedRequests = ref<Set<string>>(new Set())

function toggleExpand(id: string) {
  if (expandedRequests.value.has(id)) {
    expandedRequests.value.delete(id)
  } else {
    expandedRequests.value.add(id)
  }
}

function isExpanded(id: string): boolean {
  return expandedRequests.value.has(id)
}

// `getHost` gives `api.example.com`, `formatUrl` gives `/users/1?…`; together they read as the board's line
const lastLine = computed(() => {
  const r = requests.value[requests.value.length - 1]
  return r
    ? `${r.statusCode ?? r.error ?? '—'} ${r.method} ${getHost(r.url)}${formatUrl(r.url)}`
    : ''
})

// The store keeps requests across runs; only the current run's carry a trail (its origins mean nothing to older rows)
const currentIds = computed(
  () => new Set((sessionStore.activeSession?.result?.httpRequests ?? []).map((r) => r.id))
)
const traceOrigin = (r: HttpRequest): RunOrigin | undefined =>
  currentIds.value.has(r.id) ? r.origin : undefined

// Which rows a trace or a hover points at
const matches = (o: RunOrigin | undefined, line: number, block: number | null) =>
  originMatches(o, { line, block })
const flashed = ref<Set<string>>(new Set())
function isHit(r: HttpRequest): boolean {
  const h = mosaic.hover
  return (h !== null && matches(traceOrigin(r), h.line, h.block)) || flashed.value.has(r.id)
}
let flashTimer: ReturnType<typeof setTimeout> | null = null
watch(
  () => mosaic.trace,
  async (trace) => {
    if (!trace || trace.target.kind !== 'requests') return
    const { line, block } = trace.target
    const projectId = projectStore.activeProjectId ?? ''
    if (mosaic.expanded && mosaic.expanded !== 'requests') mosaic.restore()
    if (mosaic.layout(projectId).collapsed.requests) {
      mosaic.setCollapsed(projectId, 'requests', false)
    }
    const hits = requests.value.filter((r) => matches(traceOrigin(r), line, block)).map((r) => r.id)
    flashed.value = new Set(hits)
    if (flashTimer) clearTimeout(flashTimer)
    flashTimer = setTimeout(() => (flashed.value = new Set()), 1200)
    await nextTick()
    if (hits.length) {
      rootRef.value
        ?.querySelector(`[data-request-id="${hits[0]}"]`)
        ?.scrollIntoView({ block: 'nearest' })
    }
  }
)

// The method as coloured text, as on the boards: GET blue, POST green, PUT/PATCH amber, DELETE red
function getMethodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'text-blue-400'
    case 'POST':
      return 'text-emerald-400'
    case 'PUT':
    case 'PATCH':
      return 'text-amber-400'
    case 'DELETE':
      return 'text-red-400'
    default:
      return 'text-zinc-400'
  }
}

// The opened request's body: JSON (pretty, coloured) when it parses, else raw; per request
const bodyViews = ref<Map<string, 'json' | 'raw'>>(new Map())
function bodyIsJson(request: HttpRequest): boolean {
  if (!request.responseBody || cutNote(request)) return false // a cut body never parses
  const type = getContentType(request.responseHeaders)
  if (type.includes('application/json') || type.includes('+json')) return true
  return sniffBodyFormat(request.responseBody) === 'json'
}
function bodyView(request: HttpRequest): 'json' | 'raw' {
  if (!bodyIsJson(request)) return 'raw'
  return bodyViews.value.get(request.id) ?? 'json'
}
function setBodyView(id: string, view: 'json' | 'raw'): void {
  bodyViews.value.set(id, view)
  bodyViews.value = new Map(bodyViews.value)
}
async function copyBody(request: HttpRequest): Promise<void> {
  try {
    await navigator.clipboard.writeText(request.responseBody ?? '')
  } catch (error) {
    notify({ kind: 'error', scope: 'requests', message: `Could not copy: ${error}` })
    return
  }
  const cut = cutNote(request)
  notify({
    kind: 'success',
    scope: 'requests',
    message: cut ? `Copied the ${cut} — the rest was not captured` : 'Response body copied'
  })
}
function headerLines(headers: Record<string, string | string[]>): [string, string][] {
  return Object.entries(headers ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(', ') : v])
}
function contentTypeShort(request: HttpRequest): string {
  return getContentType(request.responseHeaders).split(';')[0].trim()
}

// Headers beside the body when the panel is wide enough, stacked otherwise. The list only
// exists while the panel shows its body, so the observer follows the element, not the mount.
const listRef = ref<HTMLDivElement | null>(null)
const wide = ref(true)
let widthObserver: ResizeObserver | null = null
watch(listRef, (el) => {
  if (typeof ResizeObserver === 'undefined') return
  widthObserver ??= new ResizeObserver((entries) => {
    wide.value = entries[0].contentRect.width >= 560
  })
  widthObserver.disconnect()
  if (el) widthObserver.observe(el)
})
onUnmounted(() => widthObserver?.disconnect())

// A body over the capture limit is kept as its first part plus the full size
function cutNote(request: HttpRequest): string | null {
  return request.responseBodySize
    ? `first ${formatBytes(request.responseBody?.length ?? 0)} of ${formatBytes(request.responseBodySize)}`
    : null
}
function responseSize(request: HttpRequest): string {
  return cutNote(request) ?? formatBytes(request.responseBody?.length ?? 0)
}

function getStatusColor(status: number | null): string {
  if (status === null) return 'text-zinc-500'
  if (status >= 200 && status < 300) return 'text-emerald-400'
  if (status >= 300 && status < 400) return 'text-blue-400'
  if (status >= 400 && status < 500) return 'text-amber-400'
  if (status >= 500) return 'text-red-400'
  return 'text-zinc-400'
}

function formatDuration(duration: number | null): string {
  if (duration === null) return '-'
  if (duration < 1000) return `${duration} ms`
  return `${(duration / 1000).toFixed(2)} s`
}

function formatUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return url
  }
}

function getHost(url: string): string {
  try {
    const parsed = new URL(url)
    return parsed.host
  } catch {
    return ''
  }
}

// Get content type from headers (handles both string and array values)
function getContentType(headers: Record<string, string | string[]>): string {
  if (!headers) return ''
  // Try common header name variations
  const contentType = headers['Content-Type'] || headers['content-type'] || ''
  const value = Array.isArray(contentType) ? contentType[0] : contentType
  return value.toLowerCase()
}

// Escape HTML characters
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Highlight JSON syntax
function highlightJson(str: string): string {
  let result = escapeHtml(str)

  // Values first — a key's span would otherwise sit between the colon and its value
  result = result.replace(/:\s*(&quot;[^&]*&quot;)/g, ': <span class="text-emerald-400">$1</span>')
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="text-amber-400">$1</span>')
  result = result.replace(/:\s*(true|false|null)\b/gi, ': <span class="text-red-400">$1</span>')

  // Then the keys: a string followed by a colon
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*:)/g,
    '<span class="text-orange-400">$1</span><span class="text-zinc-500">$2</span>'
  )

  // Brackets
  result = result.replace(/([\[\]{}])/g, '<span class="text-zinc-500">$1</span>')

  return result
}

// Highlight XML/HTML syntax
function highlightXml(str: string): string {
  let result = escapeHtml(str)

  // Highlight tags
  result = result.replace(
    /(&lt;\/?[a-zA-Z][a-zA-Z0-9:-]*)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  // Highlight attributes
  result = result.replace(
    /(\s)([a-zA-Z][a-zA-Z0-9:-]*)=/g,
    '$1<span class="text-purple-400">$2</span>='
  )

  // Highlight attribute values
  result = result.replace(/=(&quot;[^&]*&quot;)/g, '=<span class="text-emerald-400">$1</span>')

  // Highlight closing >
  result = result.replace(/(\/?&gt;)/g, '<span class="text-cyan-400">$1</span>')

  return result
}

// Render a body string with the given format (used by header-branch and sniffer-fallback).
function renderBody(body: string, format: 'json' | 'xml' | 'html' | 'text'): string {
  if (format === 'json') {
    try {
      const parsed = JSON.parse(body)
      return highlightJson(JSON.stringify(parsed, null, 2))
    } catch {
      return escapeHtml(body)
    }
  }
  if (format === 'xml' || format === 'html') {
    return highlightXml(body)
  }
  return escapeHtml(body)
}

// Format and highlight response body based on content type, with sniffer fallback.
function formatResponseBody(request: HttpRequest): string {
  const body = request.responseBody
  if (!body) return 'No body'

  const contentType = getContentType(request.responseHeaders)

  if (contentType.includes('application/json') || contentType.includes('+json')) {
    return renderBody(body, 'json')
  }

  if (
    contentType.includes('application/xml') ||
    contentType.includes('text/xml') ||
    contentType.includes('+xml')
  ) {
    return renderBody(body, 'xml')
  }

  if (contentType.includes('text/html')) {
    return renderBody(body, 'html')
  }

  return renderBody(body, sniffBodyFormat(body))
}

// Format and highlight request body based on content type, with sniffer fallback.
function formatRequestBody(request: HttpRequest): string {
  const body = request.requestBody
  if (!body) return 'No body'

  const contentType = getContentType(request.requestHeaders)

  if (contentType.includes('application/json') || contentType.includes('+json')) {
    return renderBody(body, 'json')
  }

  if (
    contentType.includes('application/xml') ||
    contentType.includes('text/xml') ||
    contentType.includes('+xml')
  ) {
    return renderBody(body, 'xml')
  }

  // Form data - highlight key=value pairs
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const escaped = escapeHtml(body)
    return escaped.replace(
      /([^&=]+)=([^&]*)/g,
      '<span class="text-amber-400">$1</span>=<span class="text-emerald-400">$2</span>'
    )
  }

  return renderBody(body, sniffBodyFormat(body))
}

// Get content type label for display (header-based)
function getContentTypeLabel(headers: Record<string, string | string[]>): string {
  const contentType = getContentType(headers)
  if (contentType.includes('application/json') || contentType.includes('+json')) return 'JSON'
  if (contentType.includes('application/xml') || contentType.includes('+xml')) return 'XML'
  if (contentType.includes('text/xml')) return 'XML'
  if (contentType.includes('text/html')) return 'HTML'
  if (contentType.includes('text/plain')) return 'TEXT'
  if (contentType.includes('application/x-www-form-urlencoded')) return 'FORM'
  return ''
}

// Get label for a body, falling back to content sniffing when the header is missing
// or generic. The tilde prefix signals "detected, not declared".
function getBodyLabel(headers: Record<string, string | string[]>, body: string | null): string {
  const headerLabel = getContentTypeLabel(headers)
  if (headerLabel && headerLabel !== 'TEXT') return headerLabel
  if (!body) return headerLabel
  const sniffed = sniffBodyFormat(body)
  if (sniffed === 'json') return '~JSON'
  if (sniffed === 'xml') return '~XML'
  if (sniffed === 'html') return '~HTML'
  return headerLabel
}

function handleClear() {
  httpStore.clearRequests()
}

function openSearchModal() {
  usePalette().open({ group: 'captures', filter: 'http' })
}

function openDetailModal(request: HttpRequest, e: MouseEvent) {
  e.stopPropagation()
  try {
    const url = new URL(request.url)
    pushDetailModal('http', request, `${request.method} ${url.pathname}`)
  } catch {
    pushDetailModal('http', request, `${request.method} ${request.url}`)
  }
}
</script>

<template>
  <MosaicPanel
    id="requests"
    title="Requests"
    :count="requests.length"
    :off="!httpStore.isEnabled"
    :last-line="lastLine"
    @toggle-capture="httpStore.toggleEnabled()"
  >
    <template #tools>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="requests.length === 0"
        title="Search requests"
        aria-label="Search requests"
        @click="openSearchModal"
      >
        <Search class="h-3 w-3" />
      </button>
      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="requests.length === 0"
        title="Clear all requests"
        aria-label="Clear all requests"
        @click="handleClear"
      >
        <Trash2 class="h-3 w-3" />
      </button>
    </template>

    <div ref="rootRef">
      <div ref="listRef">
        <div
          v-for="request in requests"
          :key="request.id"
          data-test="request-row"
          :data-request-id="request.id"
          class="request-row group border-b theme-border transition-colors"
          :class="{ 'trace-hit': isHit(request) }"
        >
          <!-- Two lines, as on the boards: method · status · time · origin · size, then the url -->
          <div
            class="cursor-pointer py-2 pl-2.5 pr-3 font-mono text-[11px] transition-colors hover:theme-bg-hover"
            @click="toggleExpand(request.id)"
          >
            <div data-test="request-line" class="flex items-center gap-2">
              <button
                class="flex h-3 w-3 flex-shrink-0 items-center justify-center theme-text-muted"
              >
                <ChevronDown v-if="isExpanded(request.id)" class="h-3 w-3" />
                <ChevronRight v-else class="h-3 w-3" />
              </button>
              <span class="flex-shrink-0 font-medium" :class="getMethodColor(request.method)">
                {{ request.method }}
              </span>
              <span
                v-if="request.statusCode !== null"
                class="flex-shrink-0"
                :class="getStatusColor(request.statusCode)"
              >
                {{ request.statusCode }}
              </span>
              <span v-else-if="request.error" class="flex-shrink-0 text-red-400">Error</span>
              <span class="flex-shrink-0 theme-text-muted">{{
                formatDuration(request.duration)
              }}</span>
              <TraceChip :origin="traceOrigin(request)" />
              <span class="ml-auto flex-shrink-0 text-[10px] theme-text-muted">{{
                responseSize(request)
              }}</span>
              <AskButton :attachment="() => requestAttachment(request)" />
              <button
                class="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded theme-text-muted transition-colors hover:theme-bg-tertiary hover:theme-text-primary"
                @click="openDetailModal(request, $event)"
                title="Open in modal"
              >
                <Maximize2 class="h-3 w-3" />
              </button>
            </div>
            <div
              data-test="request-url"
              class="mt-[3px] truncate pl-5 theme-text-secondary"
              :title="request.url"
            >
              {{ getHost(request.url) }}{{ formatUrl(request.url) }}
            </div>
          </div>

          <!-- Opened, as on the board: the request line, headers on the left, the body on the right -->
          <div
            v-if="isExpanded(request.id)"
            data-test="request-open"
            class="border-t theme-border font-mono text-[11px] leading-[18px]"
          >
            <div
              data-test="open-line"
              class="flex items-center gap-3 border-b theme-border px-3 py-2"
            >
              <span
                v-if="request.statusCode !== null"
                class="flex-none"
                :class="getStatusColor(request.statusCode)"
                >{{ request.statusCode }}</span
              >
              <span v-else-if="request.error" class="flex-none text-red-400">Error</span>
              <span class="flex-none font-medium" :class="getMethodColor(request.method)">{{
                request.method
              }}</span>
              <span class="min-w-0 truncate theme-text-primary" :title="request.url">{{
                request.url
              }}</span>
              <span class="ml-auto flex-none theme-text-muted"
                >{{ formatDuration(request.duration) }} · {{ responseSize(request)
                }}<template v-if="contentTypeShort(request)">
                  · {{ contentTypeShort(request) }}</template
                ></span
              >
            </div>
            <div class="grid" :class="wide ? 'grid-cols-[300px_minmax(0,1fr)]' : 'grid-cols-1'">
              <div
                data-test="open-headers"
                class="min-w-0 px-3 py-2.5 theme-text-muted"
                :class="wide ? 'border-r theme-border' : 'border-b theme-border'"
              >
                <div
                  class="mb-1.5 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted"
                >
                  Request headers
                </div>
                <div v-if="!headerLines(request.requestHeaders).length" class="opacity-60">
                  none
                </div>
                <div
                  v-for="[k, v] in headerLines(request.requestHeaders)"
                  :key="k"
                  class="truncate"
                >
                  {{ k }}: <span class="theme-text-secondary">{{ v }}</span>
                </div>
                <template v-if="request.requestBody">
                  <div
                    class="mb-1.5 mt-3.5 flex items-center gap-2 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted"
                  >
                    Request body
                    <span
                      v-if="getBodyLabel(request.requestHeaders, request.requestBody)"
                      class="normal-case tracking-normal theme-text-secondary"
                      >{{ getBodyLabel(request.requestHeaders, request.requestBody) }}</span
                    >
                  </div>
                  <pre
                    class="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words theme-text-secondary"
                    v-html="formatRequestBody(request)"
                  ></pre>
                </template>
                <template v-if="request.statusCode !== null">
                  <div
                    class="mb-1.5 mt-3.5 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted"
                  >
                    Response headers
                  </div>
                  <div v-if="!headerLines(request.responseHeaders).length" class="opacity-60">
                    none
                  </div>
                  <div
                    v-for="[k, v] in headerLines(request.responseHeaders)"
                    :key="k"
                    class="truncate"
                  >
                    {{ k }}: <span class="theme-text-secondary">{{ v }}</span>
                  </div>
                </template>
              </div>
              <div data-test="open-body" class="min-w-0 px-3 py-2.5">
                <div
                  class="mb-1.5 flex items-center gap-3 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted"
                >
                  Response body
                  <span
                    class="ml-auto flex items-center gap-2.5 normal-case tracking-normal"
                    style="font-size: 11px"
                  >
                    <button
                      v-if="bodyIsJson(request)"
                      data-test="body-json"
                      type="button"
                      :aria-pressed="bodyView(request) === 'json'"
                      :class="
                        bodyView(request) === 'json'
                          ? 'theme-text-primary'
                          : 'hover:theme-text-primary'
                      "
                      @click.stop="setBodyView(request.id, 'json')"
                    >
                      JSON
                    </button>
                    <button
                      v-if="request.responseBody"
                      data-test="body-raw"
                      type="button"
                      :aria-pressed="bodyView(request) === 'raw'"
                      :class="
                        bodyView(request) === 'raw'
                          ? 'theme-text-primary'
                          : 'hover:theme-text-primary'
                      "
                      @click.stop="setBodyView(request.id, 'raw')"
                    >
                      Raw
                    </button>
                    <button
                      v-if="request.responseBody"
                      data-test="body-copy"
                      type="button"
                      class="hover:theme-text-primary"
                      @click.stop="copyBody(request)"
                    >
                      Copy
                    </button>
                  </span>
                </div>
                <pre
                  v-if="request.responseBody && bodyView(request) === 'json'"
                  class="m-0 whitespace-pre-wrap break-words theme-text-secondary"
                  v-html="formatResponseBody(request)"
                ></pre>
                <pre
                  v-else-if="request.responseBody"
                  class="m-0 whitespace-pre-wrap break-words theme-text-secondary"
                  >{{ request.responseBody }}</pre
                >
                <div v-else-if="!request.error" class="theme-text-muted opacity-60">none</div>
                <div
                  v-if="request.error"
                  class="mt-2 rounded bg-red-500/10 px-2 py-1.5 text-red-400"
                >
                  {{ request.error }}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </MosaicPanel>
</template>

<style>
/* The rail is the panel's colour, as on the boards: blue for requests */
.request-row {
  box-shadow: inset 2px 0 0 #60a5fa;
}
</style>

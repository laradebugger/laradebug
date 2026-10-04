<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { Trash2, ChevronRight, ChevronDown, Clock, Search, Maximize2 } from 'lucide-vue-next'
import type { RunOrigin } from '@shared/types'
import { useHttpStore, type HttpRequest } from '../../stores/httpStore'
import { useModalStack } from '../../composables/useModalStack'
import { usePalette } from '../../composables/usePalette'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { sniffBodyFormat } from '../../utils/bodySniffer'
import MosaicPanel from './MosaicPanel.vue'
import TraceChip from './TraceChip.vue'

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
  !!o && (block !== null ? o.block === block : o.block === null && o.line === line)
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

function getMethodColor(method: string): string {
  switch (method.toUpperCase()) {
    case 'GET':
      return 'bg-emerald-500/20 text-emerald-400'
    case 'POST':
      return 'bg-blue-500/20 text-blue-400'
    case 'PUT':
    case 'PATCH':
      return 'bg-amber-500/20 text-amber-400'
    case 'DELETE':
      return 'bg-red-500/20 text-red-400'
    default:
      return 'bg-zinc-500/20 text-zinc-400'
  }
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
  if (duration < 1000) return `${duration}ms`
  return `${(duration / 1000).toFixed(2)}s`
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

function formatHeaders(headers: Record<string, string | string[]>): string {
  if (!headers || Object.keys(headers).length === 0) return 'No headers'
  return Object.entries(headers)
    .map(([key, value]) => {
      const val = Array.isArray(value) ? value.join(', ') : value
      return `${key}: ${val}`
    })
    .join('\n')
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

  // Highlight keys
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*:)/g,
    '<span class="text-amber-400">$1</span><span class="text-zinc-500">$2</span>'
  )

  // Highlight string values
  result = result.replace(/:\s*(&quot;[^&]*&quot;)/g, ': <span class="text-emerald-400">$1</span>')

  // Highlight numbers
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="text-orange-400">$1</span>')

  // Highlight booleans and null
  result = result.replace(/:\s*(true|false|null)\b/gi, ': <span class="text-red-400">$1</span>')

  // Highlight brackets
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
      <div>
        <div
          v-for="request in requests"
          :key="request.id"
          data-test="request-row"
          :data-request-id="request.id"
          class="border-b theme-border transition-colors"
          :class="{ 'trace-hit': isHit(request) }"
        >
          <!-- Request Summary Row -->
          <div
            class="flex items-center gap-3 px-3 py-2 cursor-pointer hover:theme-bg-hover transition-colors"
            @click="toggleExpand(request.id)"
          >
            <!-- Expand/Collapse Arrow -->
            <button class="flex-shrink-0 w-4 h-4 flex items-center justify-center theme-text-muted">
              <ChevronDown v-if="isExpanded(request.id)" class="w-3.5 h-3.5" />
              <ChevronRight v-else class="w-3.5 h-3.5" />
            </button>

            <!-- Method Badge -->
            <span
              class="flex-shrink-0 px-1.5 py-0.5 text-[10px] font-bold rounded uppercase"
              :class="getMethodColor(request.method)"
            >
              {{ request.method }}
            </span>
            <TraceChip :origin="traceOrigin(request)" />

            <!-- URL -->
            <div class="flex-1 min-w-0 flex items-center gap-2">
              <span class="text-[11px] theme-text-muted truncate">{{ getHost(request.url) }}</span>
              <span class="text-xs theme-text-primary truncate">{{ formatUrl(request.url) }}</span>
            </div>

            <!-- Status Code -->
            <span
              v-if="request.statusCode !== null"
              class="flex-shrink-0 text-xs font-mono font-medium"
              :class="getStatusColor(request.statusCode)"
            >
              {{ request.statusCode }}
            </span>
            <span v-else-if="request.error" class="flex-shrink-0 text-xs font-medium text-red-400">
              Error
            </span>

            <!-- Duration -->
            <span
              class="flex-shrink-0 flex items-center gap-1 text-[11px] theme-text-muted font-mono"
            >
              <Clock class="w-3 h-3" />
              {{ formatDuration(request.duration) }}
            </span>

            <!-- Expand to Modal Button -->
            <button
              class="flex-shrink-0 w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-tertiary hover:theme-text-primary transition-colors"
              @click="openDetailModal(request, $event)"
              title="Open in modal"
            >
              <Maximize2 class="w-3 h-3" />
            </button>
          </div>

          <!-- Expanded Details -->
          <div v-if="isExpanded(request.id)" class="px-3 pb-3 space-y-2">
            <!-- Full URL -->
            <div>
              <div class="text-[10px] theme-text-muted uppercase font-medium mb-1">URL</div>
              <div
                class="text-xs theme-text-primary font-mono break-all theme-bg-tertiary/50 px-2 py-1.5 rounded"
              >
                {{ request.url }}
              </div>
            </div>

            <!-- Request Headers -->
            <div>
              <div class="text-[10px] theme-text-muted uppercase font-medium mb-1">
                Request Headers
              </div>
              <pre
                class="text-xs theme-text-primary font-mono theme-bg-tertiary/50 px-2 py-1.5 rounded overflow-auto max-h-32 whitespace-pre-wrap"
                >{{ formatHeaders(request.requestHeaders) }}</pre
              >
            </div>

            <!-- Request Body -->
            <div v-if="request.requestBody">
              <div class="flex items-center gap-2 mb-1">
                <span class="text-[10px] theme-text-muted uppercase font-medium">Request Body</span>
                <span
                  v-if="getBodyLabel(request.requestHeaders, request.requestBody)"
                  class="px-1.5 py-0.5 text-[9px] font-medium rounded theme-bg-tertiary theme-text-secondary"
                  >{{ getBodyLabel(request.requestHeaders, request.requestBody) }}</span
                >
              </div>
              <pre
                class="text-xs theme-text-primary font-mono theme-bg-tertiary/50 px-2 py-1.5 rounded overflow-auto max-h-48 whitespace-pre-wrap"
                v-html="formatRequestBody(request)"
              ></pre>
            </div>

            <!-- Response Headers -->
            <div v-if="request.statusCode !== null">
              <div class="text-[10px] theme-text-muted uppercase font-medium mb-1">
                Response Headers
              </div>
              <pre
                class="text-xs theme-text-primary font-mono theme-bg-tertiary/50 px-2 py-1.5 rounded overflow-auto max-h-32 whitespace-pre-wrap"
                >{{ formatHeaders(request.responseHeaders) }}</pre
              >
            </div>

            <!-- Response Body -->
            <div v-if="request.responseBody">
              <div class="flex items-center gap-2 mb-1">
                <span class="text-[10px] theme-text-muted uppercase font-medium"
                  >Response Body</span
                >
                <span
                  v-if="getBodyLabel(request.responseHeaders, request.responseBody)"
                  class="px-1.5 py-0.5 text-[9px] font-medium rounded theme-bg-tertiary theme-text-secondary"
                  >{{ getBodyLabel(request.responseHeaders, request.responseBody) }}</span
                >
              </div>
              <pre
                class="text-xs theme-text-primary font-mono theme-bg-tertiary/50 px-2 py-1.5 rounded overflow-auto max-h-64 whitespace-pre-wrap"
                v-html="formatResponseBody(request)"
              ></pre>
            </div>

            <!-- Error -->
            <div v-if="request.error">
              <div class="text-[10px] text-red-400 uppercase font-medium mb-1">Error</div>
              <div class="text-xs text-red-400 font-mono bg-red-500/10 px-2 py-1.5 rounded">
                {{ request.error }}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </MosaicPanel>
</template>

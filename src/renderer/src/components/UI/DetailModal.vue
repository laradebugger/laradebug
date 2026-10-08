<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import {
  Copy,
  Download,
  Search,
  ChevronUp,
  ChevronDown
} from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import type {
  ModalInstance,
  SQLQuery,
  DebuggerEvent,
  PailLogEntry,
  HttpRequest,
  OutputData
} from '../../../../shared/types'
import { parseExceptionDump } from '../../utils/exceptionDump'
import { dumpValue, dumpKind, framesOf } from '../../utils/dumpValue'
import ExceptionView from './ExceptionView.vue'
import StackFrames from './StackFrames.vue'
import BaseModal from './BaseModal.vue'
import DetailValue from '../Detail/DetailValue.vue'
import { highlightBlock, markMatches } from '../../utils/highlight'
import RequestView from '../Detail/RequestView.vue'
import { parseLogValue } from '../../utils/varExport'
import { fromJson } from '../../utils/valueTree'
import ValueTree from '../Detail/ValueTree.vue'
import { DEFAULT_VALUE_CAPTURE } from '@shared/types'
import { useSettingsStore } from '../../stores/settingsStore'

const props = defineProps<{
  modal: ModalInstance
}>()

const { popModal } = useModalStack()

const searchQuery = ref('')
const debouncedSearchQuery = ref('')
const searchInputRef = ref<HTMLInputElement | null>(null)
const contentRef = ref<HTMLElement | null>(null)
const copied = ref(false)
const currentMatchIndex = ref(0)
const isSearching = ref(false)
const formattedContentHtml = ref('')
let debounceTimeout: ReturnType<typeof setTimeout> | null = null

const MIN_SEARCH_LENGTH = 2 // Minimum characters before searching

// Debounce search to avoid UI freezing on large content
watch(searchQuery, (newValue) => {
  if (debounceTimeout) clearTimeout(debounceTimeout)

  const trimmed = newValue.trim()

  // Only search if we have minimum characters
  if (trimmed.length > 0 && trimmed.length < MIN_SEARCH_LENGTH) {
    // Not enough characters - clear search state but don't show loading
    isSearching.value = false
    return
  }

  if (trimmed.length >= MIN_SEARCH_LENGTH) {
    isSearching.value = true
  }

  debounceTimeout = setTimeout(() => {
    // Only update debounced value if empty or meets minimum
    if (trimmed.length === 0 || trimmed.length >= MIN_SEARCH_LENGTH) {
      debouncedSearchQuery.value = newValue
      currentMatchIndex.value = 0
    }
    isSearching.value = false
  }, 250)
})


// prettier-ignore
const sqlKeywords = new Set([
  'SELECT', 'FROM', 'WHERE', 'AND', 'OR', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'OUTER', 'ON',
  'ORDER', 'BY', 'GROUP', 'HAVING', 'LIMIT', 'OFFSET',
  'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE',
  'CREATE', 'ALTER', 'DROP', 'TABLE', 'INDEX',
  'AS', 'IN', 'NOT', 'NULL', 'IS', 'LIKE', 'BETWEEN', 'EXISTS', 'DISTINCT',
  'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'ASC', 'DESC'
])

// Get raw text content for copying/searching
// A block with a captured tree and a request render through their own views;
// everything else is the text path with search, copy and download
const settingsStore = useSettingsStore()

// A log message that is data (an exported array, JSON) is shown as a value: table, tree, json, php
const loggedValue = computed(() =>
  props.modal.panelType === 'pail' ? parseLogValue((props.modal.data as PailLogEntry).message) : null
)
const maxItems = (): number =>
  (settingsStore.settings.valueCapture ?? DEFAULT_VALUE_CAPTURE).maxItems
const valueNode = computed(() => {
  if (props.modal.panelType === 'output') return (props.modal.data as OutputData).value ?? null
  if (props.modal.panelType === 'debugger') return dumpValue(props.modal.data as DebuggerEvent, maxItems())
  return loggedValue.value !== null ? fromJson(loggedValue.value, maxItems()) : null
})
// The value's text: the log message itself; its context is shown under the value instead
const valueText = computed(() =>
  loggedValue.value !== null ? (props.modal.data as PailLogEntry).message : rawContent.value
)
const contextNode = computed(() => {
  if (loggedValue.value === null) return null
  const context = (props.modal.data as PailLogEntry).context
  return context && Object.keys(context).length > 0 ? fromJson(context, maxItems()) : null
})
// A dump: what it is, where it came from, and a measure's numbers
const dump = computed(() => {
  if (props.modal.panelType !== 'debugger') return null
  const e = props.modal.data as DebuggerEvent
  const where =
    e.line !== undefined
      ? `line ${e.line}`
      : e.origin?.file
        ? `${e.origin.file.split('/').slice(-2).join('/')}${e.origin.line_number ? `:${e.origin.line_number}` : ''}`
        : null
  // the full path on hover, for a dump from elsewhere
  const path =
    e.line === undefined && e.origin?.file
      ? `${e.origin.file}${e.origin.line_number ? `:${e.origin.line_number}` : ''}`
      : undefined
  return {
    kind: dumpKind(e, maxItems()),
    label: e.label,
    where,
    path,
    source: e.source === 'laradumps' ? 'ds' : 'ray'
  }
})
const measure = computed(() => {
  if (props.modal.panelType !== 'debugger') return null
  const e = props.modal.data as DebuggerEvent
  if (e.type !== 'measure' || e.content === null || typeof e.content !== 'object') return null
  const c = e.content as { time?: number; maxMemory?: number; name?: string }
  // ray()->measure()'s first call only starts the timer
  if (!c.time && !c.maxMemory) return { time: 'timer started', memory: null, name: null }
  return {
    time: typeof c.time === 'number' ? `${Math.round(c.time)} ms` : '—',
    memory: typeof c.maxMemory === 'number' ? `${(c.maxMemory / 1024 / 1024).toFixed(1)} MB` : null,
    name: c.name && c.name !== 'default' ? c.name : null
  }
})
const httpRequest = computed(() =>
  props.modal.panelType === 'http' ? (props.modal.data as HttpRequest) : null
)
const textPath = computed(() => !valueNode.value && !httpRequest.value)

const rawContent = computed(() => {
  const { panelType, data } = props.modal

  switch (panelType) {
    case 'sql': {
      const query = data as SQLQuery
      let sql = query.query
      query.bindings.forEach((binding) => {
        const value = typeof binding === 'string' ? `'${binding}'` : String(binding)
        sql = sql.replace('?', value)
      })
      return sql
    }
    case 'debugger': {
      const event = data as DebuggerEvent
      return formatDebuggerContent(event.content)
    }
    case 'pail': {
      const entry = data as PailLogEntry
      let result = entry.message
      if (entry.context && Object.keys(entry.context).length > 0) {
        result += '\n\nContext:\n' + JSON.stringify(entry.context, null, 2)
      }
      return result
    }
    case 'http': {
      const request = data as HttpRequest
      return JSON.stringify(
        {
          method: request.method,
          url: request.url,
          requestHeaders: request.requestHeaders,
          requestBody: request.requestBody ? JSON.parse(request.requestBody) : null,
          statusCode: request.statusCode,
          responseHeaders: request.responseHeaders,
          responseBody: request.responseBody ? JSON.parse(request.responseBody) : null,
          duration: request.duration,
          error: request.error
        },
        null,
        2
      )
    }
    case 'output': {
      const output = data as OutputData
      return output.content
    }
    default:
      return ''
  }
})

// ray()->trace() / ->caller()
const stack = computed(() => {
  if (props.modal.panelType !== 'debugger') return null
  const e = props.modal.data as DebuggerEvent
  return e.type === 'trace' || e.type === 'caller' ? framesOf(e) : null
})
const parsedException = computed(() => {
  if (props.modal.panelType !== 'debugger') return null
  return parseExceptionDump((props.modal.data as DebuggerEvent).content)
})

// Count search matches (uses debounced query)
const matchCount = computed(() => {
  if (!debouncedSearchQuery.value.trim()) return 0
  const regex = new RegExp(escapeRegex(debouncedSearchQuery.value), 'gi')
  const matches = rawContent.value.match(regex)
  return matches ? matches.length : 0
})

// Navigate to previous match
function goToPreviousMatch() {
  if (matchCount.value === 0) return
  currentMatchIndex.value =
    currentMatchIndex.value <= 0 ? matchCount.value - 1 : currentMatchIndex.value - 1
  nextTick(() => scrollToCurrentMatch())
}

// Navigate to next match
function goToNextMatch() {
  if (matchCount.value === 0) return
  currentMatchIndex.value =
    currentMatchIndex.value >= matchCount.value - 1 ? 0 : currentMatchIndex.value + 1
  nextTick(() => scrollToCurrentMatch())
}

// Scroll to current match
function scrollToCurrentMatch() {
  if (!contentRef.value) return
  const marks = contentRef.value.querySelectorAll('mark')
  if (marks.length === 0) return

  // Update active class on marks
  marks.forEach((mark, index) => {
    if (index === currentMatchIndex.value) {
      mark.classList.add('ring-2', 'theme-accent-ring')
      mark.scrollIntoView({ behavior: 'smooth', block: 'center' })
    } else {
      mark.classList.remove('ring-2', 'theme-accent-ring')
    }
  })
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Highlight search matches in text (uses debounced query)
function highlightSearchMatches(text: string): string {
  if (!debouncedSearchQuery.value.trim()) return escapeHtml(text)
  const escaped = escapeHtml(text)
  const searchEscaped = escapeHtml(debouncedSearchQuery.value)
  const regex = new RegExp(`(${escapeRegex(searchEscaped)})`, 'gi')
  return escaped.replace(
    regex,
    '<mark class="rounded px-0.5">$1</mark>'
  )
}

// Format SQL with syntax highlighting and search highlights
function formatSql(query: string): string {
  let formatted = query.replace(/\s+/g, ' ').trim()

  // Add newlines
  const clauses = [
    'FROM',
    'WHERE',
    'AND',
    'OR',
    'JOIN',
    'LEFT JOIN',
    'RIGHT JOIN',
    'INNER JOIN',
    'OUTER JOIN',
    'ORDER BY',
    'GROUP BY',
    'HAVING',
    'LIMIT',
    'OFFSET',
    'SET',
    'VALUES'
  ]
  for (const clause of clauses) {
    const regex = new RegExp(`\\s+(${clause})\\b`, 'gi')
    const indent = ['AND', 'OR', 'ON'].includes(clause.toUpperCase()) ? '    ' : ''
    formatted = formatted.replace(regex, `\n${indent}$1`)
  }
  formatted = formatted.replace(/\s+ON\b/gi, '\n    ON')

  // Tokenize and highlight
  let result = ''
  let i = 0

  while (i < formatted.length) {
    if (/\s/.test(formatted[i])) {
      let ws = ''
      while (i < formatted.length && /\s/.test(formatted[i])) {
        ws += formatted[i]
        i++
      }
      result += ws
      continue
    }

    if (formatted[i] === '`') {
      let ident = '`'
      i++
      while (i < formatted.length && formatted[i] !== '`') {
        ident += formatted[i]
        i++
      }
      if (i < formatted.length) {
        ident += '`'
        i++
      }
      result += `<span class="theme-hl-class">${highlightSearchMatches(ident)}</span>`
      continue
    }

    if (formatted[i] === "'") {
      let str = "'"
      i++
      while (i < formatted.length && formatted[i] !== "'") {
        if (formatted[i] === '\\' && i + 1 < formatted.length) {
          str += formatted[i] + formatted[i + 1]
          i += 2
        } else {
          str += formatted[i]
          i++
        }
      }
      if (i < formatted.length) {
        str += "'"
        i++
      }
      result += `<span class="theme-hl-string">${highlightSearchMatches(str)}</span>`
      continue
    }

    if (formatted[i] === '?') {
      result += '<span class="theme-hl-key font-bold">?</span>'
      i++
      continue
    }

    if (/\d/.test(formatted[i])) {
      let num = ''
      while (i < formatted.length && /[\d.]/.test(formatted[i])) {
        num += formatted[i]
        i++
      }
      result += `<span class="theme-hl-number">${highlightSearchMatches(num)}</span>`
      continue
    }

    if (/[a-zA-Z_]/.test(formatted[i])) {
      let word = ''
      while (i < formatted.length && /[a-zA-Z_0-9]/.test(formatted[i])) {
        word += formatted[i]
        i++
      }
      const isKeyword = sqlKeywords.has(word.toUpperCase())
      if (isKeyword) {
        result += `<span class="theme-hl-link font-semibold">${highlightSearchMatches(word)}</span>`
      } else {
        result += highlightSearchMatches(word)
      }
      continue
    }

    result += escapeHtml(formatted[i])
    i++
  }

  return result
}

// Render a debugger event's object content readably: each top-level field as its
// own block, with multi-line string values (e.g. a cleaned exception/trace dump)
// shown as real line breaks instead of an escaped JSON string.
function formatDebuggerContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (content === null || content === undefined) return String(content)
  if (typeof content !== 'object' || Array.isArray(content)) {
    try {
      return JSON.stringify(content, null, 2)
    } catch {
      return String(content)
    }
  }
  return Object.entries(content as Record<string, unknown>)
    .map(([key, val]) => {
      if (typeof val === 'string') {
        return val.includes('\n') ? `${key}:\n${val}` : `${key}: ${val}`
      }
      try {
        return `${key}: ${JSON.stringify(val, null, 2)}`
      } catch {
        return `${key}: ${String(val)}`
      }
    })
    .join('\n\n')
}

// Format JSON with syntax highlighting
function formatJson(str: string): string {
  let result = highlightSearchMatches(str)

  // Highlight keys
  result = result.replace(
    /(&quot;[^&]*&quot;)(\s*:)/g,
    '<span class="theme-hl-key">$1</span><span class="theme-hl-meta">$2</span>'
  )

  // Highlight string values
  result = result.replace(/:\s*(&quot;[^&]*&quot;)/g, ': <span class="theme-hl-string">$1</span>')

  // Highlight numbers
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="theme-hl-number">$1</span>')

  // Highlight booleans and null
  result = result.replace(/:\s*(true|false|null)\b/gi, ': <span class="theme-hl-const">$1</span>')

  // Highlight brackets
  result = result.replace(/([\[\]{}])/g, '<span class="theme-hl-meta">$1</span>')

  return result
}

// Generate formatted HTML content (called by watcher)
function generateFormattedContent(): string {
  const { panelType, data } = props.modal

  switch (panelType) {
    case 'sql': {
      const query = data as SQLQuery
      let sql = query.query
      query.bindings.forEach((binding) => {
        const value = typeof binding === 'string' ? `'${binding}'` : String(binding)
        sql = sql.replace('?', value)
      })
      return formatSql(sql)
    }
    case 'debugger':
    case 'http':
      return formatJson(rawContent.value)
    case 'output': {
      // Printed text, coloured as the panel colours it (JSON indented), with search marks on top
      const html = highlightBlock(rawContent.value, (data as OutputData).format)
      return markMatches(html, debouncedSearchQuery.value).html
    }
    case 'pail':
    default:
      return highlightSearchMatches(rawContent.value)
  }
}

// Watch for search changes and format content asynchronously
watch(
  [debouncedSearchQuery, () => props.modal],
  () => {
    // Use requestAnimationFrame to yield to the browser before heavy computation
    requestAnimationFrame(() => {
      // Use setTimeout to push the work to the next tick, allowing UI to update
      setTimeout(() => {
        formattedContentHtml.value = generateFormattedContent()

        // Scroll to first match after formatting
        if (debouncedSearchQuery.value.trim() && matchCount.value > 0) {
          nextTick(() => scrollToCurrentMatch())
        }
      }, 0)
    })
  },
  { immediate: true }
)

// Slow query detection thresholds
function getQuerySpeedBgClass(timeMs: number): string {
  if (timeMs < 10) {
    return 'theme-ok-soft theme-text-primary' // Fast: < 10ms
  } else if (timeMs < 100) {
    return 'theme-warn-soft theme-text-primary' // Medium: 10-100ms
  } else {
    return 'theme-err-soft theme-err' // Slow: > 100ms
  }
}

// Get additional metadata for display
const metadata = computed(() => {
  const { panelType, data } = props.modal

  switch (panelType) {
    case 'sql': {
      const query = data as SQLQuery
      return {
        time: `${query.time.toFixed(2)}ms`,
        timeMs: query.time,
        bindings: query.bindings
      }
    }
    case 'debugger': {
      const event = data as DebuggerEvent
      return {
        type: event.type,
        timestamp: new Date(event.timestamp).toLocaleTimeString(),
        label: event.label,
        origin: event.origin
          ? `${event.origin.file?.split('/').slice(-2).join('/')}:${event.origin.line_number}`
          : null
      }
    }
    case 'pail': {
      const entry = data as PailLogEntry
      return {
        level: entry.level,
        timestamp: new Date(entry.timestamp).toLocaleTimeString()
      }
    }
    case 'http': {
      const request = data as HttpRequest
      return {
        method: request.method,
        status: request.statusCode,
        duration: request.duration ? `${request.duration}ms` : '-'
      }
    }
    default:
      return null
  }
})

// Get file extension for download
const fileExtension = computed(() => {
  switch (props.modal.panelType) {
    case 'sql':
      return '.sql'
    case 'debugger':
    case 'http':
      return '.json'
    default:
      return '.txt'
  }
})

function handleClose() {
  popModal(props.modal.id)
}

async function handleCopy() {
  await navigator.clipboard.writeText(rawContent.value)
  copied.value = true
  setTimeout(() => {
    copied.value = false
  }, 2000)
}

async function handleDownload() {
  const filename = `${props.modal.panelType}-${Date.now()}${fileExtension.value}`
  const result = await window.electronAPI.saveFile({
    title: 'Save Content',
    defaultPath: filename,
    filters: [{ name: 'All Files', extensions: ['*'] }],
    content: rawContent.value
  })

  if (!result.success && result.error) {
    console.error('Failed to save file:', result.error)
  }
}

function getLevelColor(level: string): string {
  // Warning text on its own fill fails AA in light: that badge reads in the primary text colour
  switch (level) {
    case 'info':
    case 'notice':
      return 'theme-info-soft theme-info'
    case 'warning':
      return 'theme-warn-soft theme-text-primary'
    case 'error':
    case 'critical':
    case 'alert':
    case 'emergency':
      return 'theme-err-soft theme-err'
    default:
      return 'theme-bg-tertiary theme-text-secondary'
  }
}

function getMethodColor(method: string): string {
  // As in the Requests panel: GET the request colour, POST green, PUT/PATCH amber, DELETE red
  switch (method.toUpperCase()) {
    case 'GET':
      return 'theme-request-soft theme-request'
    case 'POST':
      return 'theme-ok-soft theme-text-primary'
    case 'PUT':
    case 'PATCH':
      return 'theme-warn-soft theme-text-primary'
    case 'DELETE':
      return 'theme-err-soft theme-err'
    default:
      return 'theme-bg-tertiary theme-text-secondary'
  }
}

function getStatusColor(status: number | null): string {
  if (status === null) return 'theme-text-muted'
  if (status >= 200 && status < 300) return 'theme-ok'
  if (status >= 300 && status < 400) return 'theme-info'
  if (status >= 400 && status < 500) return 'theme-warn'
  if (status >= 500) return 'theme-err'
  return 'theme-text-secondary'
}



onMounted(() => {
  nextTick(() => {
    searchInputRef.value?.focus()
  })
})
</script>

<template>
  <BaseModal :open="true" :title="modal.title" size="xl" initial-focus="input" @close="handleClose">
    <template #header>
      <div class="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div class="flex items-center gap-3">
          <!-- Metadata badges -->
          <div v-if="metadata" class="flex items-center gap-2">
            <!-- SQL metadata -->
            <template v-if="modal.panelType === 'sql' && metadata.timeMs !== undefined">
              <span
                class="px-1.5 py-0.5 text-[10px] font-medium rounded"
                :class="getQuerySpeedBgClass(metadata.timeMs)"
              >
                {{ metadata.time }}
              </span>
            </template>

            <!-- Dump metadata: kind, label, where it came from, source -->
            <template v-else-if="dump">
              <span data-test="dump-meta" class="flex items-center gap-2">
                <span class="text-[11px] theme-dump">{{ dump.kind }}</span>
                <span
                  v-if="dump.label"
                  class="px-1.5 py-0.5 text-[10px] font-medium rounded theme-accent-soft theme-accent"
                  >{{ dump.label }}</span
                >
                <span
                  v-if="dump.where"
                  data-test="dump-where"
                  :title="dump.path"
                  class="rounded border theme-border px-1.5 font-mono text-[10px] theme-text-secondary"
                  >{{ dump.where }}</span
                >
                <span class="rounded px-1.5 text-[10px] theme-bg-tertiary theme-text-secondary">{{
                  dump.source
                }}</span>
              </span>
            </template>

            <!-- Pail metadata -->
            <template v-else-if="modal.panelType === 'pail'">
              <span
                class="px-1.5 py-0.5 text-[10px] font-medium rounded uppercase"
                :class="getLevelColor(metadata?.level ?? 'info')"
              >
                {{ metadata?.level }}
              </span>
            </template>

            <!-- HTTP metadata -->
            <template v-else-if="modal.panelType === 'http'">
              <span
                class="px-1.5 py-0.5 text-[10px] font-medium rounded"
                :class="getMethodColor(metadata?.method ?? 'GET')"
              >
                {{ metadata?.method }}
              </span>
              <span class="text-xs font-medium" :class="getStatusColor(metadata?.status ?? null)">
                {{ metadata?.status || '-' }}
              </span>
              <span class="text-xs theme-text-muted">{{ metadata?.duration }}</span>
            </template>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <!-- Search -->
          <div v-if="textPath" class="flex items-center gap-1">
            <div class="relative flex items-center">
              <Search class="absolute left-2 w-3.5 h-3.5 theme-text-muted" />
              <input
                ref="searchInputRef"
                v-model="searchQuery"
                type="text"
                placeholder="Search..."
                class="w-48 pl-7 pr-14 py-1 text-xs rounded theme-bg-tertiary border theme-edge theme-text-primary placeholder:theme-text-muted focus:outline-none focus:theme-edge-focus"
                @keydown.enter.prevent="$event.shiftKey ? goToPreviousMatch() : goToNextMatch()"
              />
              <span v-if="isSearching" class="absolute right-2 text-[10px] theme-text-muted">
                ...
              </span>
              <span
                v-else-if="debouncedSearchQuery && matchCount > 0"
                class="absolute right-2 text-[10px] theme-text-muted tabular-nums"
              >
                {{ currentMatchIndex + 1 }}/{{ matchCount }}
              </span>
            </div>
            <!-- Previous Match -->
            <button
              v-if="debouncedSearchQuery && matchCount > 0"
              class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click="goToPreviousMatch"
              title="Previous match (Shift+Enter)"
            >
              <ChevronUp class="w-4 h-4" />
            </button>
            <!-- Next Match -->
            <button
              v-if="debouncedSearchQuery && matchCount > 0"
              class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
              @click="goToNextMatch"
              title="Next match (Enter)"
            >
              <ChevronDown class="w-4 h-4" />
            </button>
          </div>

          <!-- Copy Button -->
          <button
            class="w-7 h-7 flex items-center justify-center rounded hover:theme-bg-hover hover:theme-text-primary transition-colors"
            :class="copied ? 'theme-ok' : 'theme-text-secondary'"
            @click="handleCopy"
            :title="copied ? 'Copied!' : 'Copy content'"
          >
            <Copy class="w-4 h-4" />
          </button>

          <!-- Download Button -->
          <button
            class="w-7 h-7 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            @click="handleDownload"
            title="Download content"
          >
            <Download class="w-4 h-4" />
          </button>

        </div>
      </div>
    </template>

    <!-- Content -->
    <RequestView v-if="httpRequest" :request="httpRequest" />
    <div v-else-if="valueNode" class="flex h-full flex-col">
      <DetailValue class="min-h-0 flex-1" :node="valueNode" :text="valueText" />
      <div
        v-if="contextNode"
        data-test="log-context"
        class="max-h-48 flex-none overflow-auto border-t theme-border px-3 py-2 text-xs"
      >
        <div class="mb-1 font-sans text-[10px] uppercase tracking-[.1em] theme-text-muted">
          Context
        </div>
        <ValueTree :node="contextNode" :open="true" />
      </div>
    </div>
    <div v-else class="flex h-full flex-col">
      <div ref="contentRef" class="min-h-0 flex-1 overflow-auto p-4 theme-bg-secondary">
        <ExceptionView
          v-if="parsedException"
          :exception="parsedException"
          :level="(modal.data as any)?.level ?? null"
        />
        <StackFrames v-else-if="stack" class="font-mono text-xs" :frames="stack" />
        <div v-else-if="measure" data-test="dump-measure" class="flex items-baseline gap-3 font-mono">
          <span class="text-2xl font-medium theme-hl-number">{{ measure.time }}</span>
          <span v-if="measure.memory" class="text-sm theme-text-primary">{{ measure.memory }}</span>
          <span v-if="measure.memory" class="text-xs theme-text-muted">peak memory</span>
          <span v-if="measure.name" class="text-xs theme-text-muted">· {{ measure.name }}</span>
        </div>
        <pre
          v-else
          class="font-mono text-xs leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary"
          v-html="formattedContentHtml"
        ></pre>
      </div>

      <!-- Footer with origin/bindings if applicable -->
      <div
        v-if="modal.panelType === 'sql' && (metadata?.bindings?.length ?? 0) > 0"
        class="px-4 py-2 border-t theme-border theme-bg-tertiary/50 text-xs"
      >
        <span class="theme-text-muted">Bindings: </span>
        <span
          v-for="(binding, bIndex) in metadata?.bindings ?? []"
          :key="bIndex"
          class="inline-block px-1.5 py-0.5 mr-1 mb-1 rounded theme-bg-tertiary theme-text-primary font-mono"
        >
          {{ typeof binding === 'string' ? `"${binding}"` : binding }}
        </span>
      </div>


    </div>
  </BaseModal>
</template>

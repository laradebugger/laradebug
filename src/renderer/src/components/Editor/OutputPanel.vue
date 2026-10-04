<script setup lang="ts">
import { ref, nextTick, watch, computed, reactive, onUnmounted } from 'vue'
import QueryTable from './QueryTable.vue'
import ExceptionView from '../UI/ExceptionView.vue'
import {
  Copy,
  Table,
  AlignLeft,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  Braces,
  AlertTriangle,
  Square
} from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import { useSettingsStore } from '../../stores/settingsStore'
import type { OutputFormat } from '../../types'
import type { ExecutionResult, ResultMode } from '@shared/types'
import { tryParseDataOnly } from '../../utils/bodySniffer'
import { viewBlocks, headline, type ViewBlock } from '../../utils/resultView'
import { toJson, autoJson } from '../../utils/valueTree'
import NoticeBar from '../UI/NoticeBar.vue'

const { pushDetailModal } = useModalStack()
const settingsStore = useSettingsStore()

// Which expression results a run shows; persisted with the settings
const RESULT_MODES: { value: ResultMode; label: string; title: string }[] = [
  {
    value: 'auto',
    label: 'Auto',
    title: 'Every expression, unless the code prints or returns something itself'
  },
  { value: 'all', label: 'All', title: 'Every expression, always' },
  { value: 'explicit', label: 'Printed', title: 'Only what the code prints or returns' }
]
const resultMode = computed(() => settingsStore.resultMode)
function setResultMode(mode: ResultMode) {
  settingsStore.updateSettings({ resultMode: mode })
}

const props = defineProps<{
  result: ExecutionResult | null
  isExecuting: boolean
  startedAt: number | null
}>()

const emit = defineEmits<{ cancel: [] }>()

const outputRef = ref<HTMLDivElement | null>(null)
const viewMode = ref<'auto' | 'raw' | 'table'>('auto')

// What the panel shows: the blocks of the last run, and the strip that says what went wrong
const blocks = computed<ViewBlock[]>(() => viewBlocks(props.result))
const strip = computed(() => headline(props.result))
const hasTimeline = computed(() => blocks.value.some((b) => b.kind === 'expression'))
// A run that only printed text renders like a single output, with the table view available
const singleOutput = computed(() =>
  blocks.value.length === 1 && blocks.value[0].kind === 'output' ? blocks.value[0].text : ''
)
const plainText = computed(() => props.result?.output ?? '')
const hasContent = computed(
  () => blocks.value.length > 0 || strip.value !== null || (props.result?.notices.length ?? 0) > 0
)
// An explicit run that printed nothing shows an empty panel; say why
const explicitButEmpty = computed(
  () =>
    props.result?.status === 'ok' &&
    props.result.resultMode === 'explicit' &&
    blocks.value.length === 0
)

// Scroll to top when a new result lands
watch(
  () => props.result,
  async () => {
    await nextTick()
    if (outputRef.value) {
      outputRef.value.scrollTop = 0
    }
  }
)

// Running timer
const now = ref(Date.now())
let ticker: ReturnType<typeof setInterval> | null = null
watch(
  () => props.isExecuting,
  (running) => {
    if (running) {
      now.value = Date.now()
      ticker = setInterval(() => {
        now.value = Date.now()
      }, 100)
    } else if (ticker) {
      clearInterval(ticker)
      ticker = null
    }
  },
  { immediate: true }
)
onUnmounted(() => {
  if (ticker) clearInterval(ticker)
})
const elapsed = computed(() =>
  props.isExecuting && props.startedAt ? ((now.value - props.startedAt) / 1000).toFixed(1) : null
)
const finishedIn = computed(() => {
  const ms = props.result?.executionTime
  if (ms === undefined || props.isExecuting) return null
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`
})

// Strip Tinker REPL prefix (`=> `, `= `) before parsing
function stripTinkerPrefix(output: string): string {
  const trimmed = output.trim()
  if (trimmed.startsWith('=> ')) return trimmed.slice(3)
  if (trimmed.startsWith('= ')) return trimmed.slice(2)
  return trimmed
}

// Per-block parse cache (key -1 = single-output path, otherwise block.index)
const parsedCache = new Map<number, unknown | null>()
function getParsed(index: number, output: string): unknown | null {
  if (parsedCache.has(index)) return parsedCache.get(index) ?? null
  // A block with a captured tree needs no guessing at the dump text
  const block = blocks.value.find((b) => b.kind === 'expression' && b.index === index)
  const result = block?.value ? toJson(block.value) : tryParseDataOnly(stripTinkerPrefix(output))
  parsedCache.set(index, result)
  return result
}

// Per-block view mode override (user's toggle choice). Default is JSON when auto-convertible.
const blockViewMode = reactive(new Map<number, 'json' | 'php'>())

function canAutoJson(index: number, rawFormat: OutputFormat | undefined, output: string): boolean {
  if (rawFormat === 'json') return true
  // Objects and models keep the dump by default: their JSON drops class, visibility and relations
  const block = blocks.value.find((b) => b.kind === 'expression' && b.index === index)
  if (block?.value) return autoJson(block.value)
  return getParsed(index, output) !== null
}

function effectiveView(
  index: number,
  rawFormat: OutputFormat | undefined,
  output: string
): 'json' | 'raw' {
  const override = blockViewMode.get(index)
  if (override === 'php') return 'raw'
  if (override === 'json') return 'json'
  return canAutoJson(index, rawFormat, output) ? 'json' : 'raw'
}

function toggleBlockView(index: number, rawFormat: OutputFormat | undefined, output: string) {
  const current = effectiveView(index, rawFormat, output)
  blockViewMode.set(index, current === 'json' ? 'php' : 'json')
}

// Try to parse output as array/collection for table display
const parsedData = computed(() => {
  if (!singleOutput.value) return null
  const data = getParsed(-1, singleOutput.value)
  if (Array.isArray(data) && data.length > 0) {
    if (data.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item))) {
      return data as Record<string, unknown>[]
    }
  }
  return null
})

const showAsTable = computed(() => {
  if (hasTimeline.value) return false
  if (viewMode.value === 'raw') return false
  return parsedData.value !== null
})

function copyOutput() {
  navigator.clipboard.writeText(plainText.value)
}

function handleTableCopy(format: 'csv' | 'json') {
  console.log(`Copied as ${format}`)
}

// Track collapsed state for each expression block
const collapsedBlocks = reactive<Set<number>>(new Set())
const expressionBlocks = computed(() => blocks.value.filter((b) => b.kind === 'expression'))

function toggleBlock(index: number) {
  if (collapsedBlocks.has(index)) {
    collapsedBlocks.delete(index)
  } else {
    collapsedBlocks.add(index)
  }
}

function isBlockCollapsed(index: number): boolean {
  return collapsedBlocks.has(index)
}

// Whether every expression block is currently collapsed
const allCollapsed = computed(() => {
  const list = expressionBlocks.value
  if (list.length === 0) return false
  return list.every((block) => collapsedBlocks.has(block.index!))
})

// Expand all blocks when all are collapsed, otherwise collapse all
function toggleAllBlocks() {
  if (allCollapsed.value) {
    collapsedBlocks.clear()
  } else {
    for (const block of expressionBlocks.value) {
      collapsedBlocks.add(block.index!)
    }
  }
}

// Reset collapsed state, view overrides, and parse cache when the result changes
watch(
  () => props.result,
  () => {
    collapsedBlocks.clear()
    blockViewMode.clear()
    parsedCache.clear()
  }
)

// Highlighting for a run that only printed text
const highlightedOutput = computed(() => {
  if (!singleOutput.value) return ''
  return highlightBlockOutput(-1, singleOutput.value)
})

// Detect format for a single block's output
function detectBlockFormat(output: string): OutputFormat {
  const trimmed = output.trim()

  // Check for PHP dump format
  if (
    /^[A-Z][a-zA-Z\\]+\s*\{#\d+/.test(trimmed) ||
    /^array:\d+\s*\[/.test(trimmed) ||
    /^\^?\s*".*"$/.test(trimmed) ||
    /^#\d+\s+[A-Z]/.test(trimmed)
  ) {
    return 'php-dump'
  }

  // Check for JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // Not valid JSON
    }
  }

  // Check for XML/HTML
  if (trimmed.startsWith('<?xml') || /^<[a-zA-Z][^>]*>/.test(trimmed)) {
    return 'xml'
  }

  // Default to php-dump for dump() output
  return 'php-dump'
}

// Try to beautify JSON string
function beautifyJson(output: string): string {
  const trimmed = output.trim()

  // Check if it looks like JSON
  if (
    (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
    (trimmed.startsWith('[') && trimmed.endsWith(']'))
  ) {
    try {
      const parsed = JSON.parse(trimmed)
      return JSON.stringify(parsed, null, 2)
    } catch {
      // Not valid JSON, return as-is
    }
  }

  return output
}

// Highlight a single block's output
function highlightBlockOutput(index: number, output: string): string {
  const format = detectBlockFormat(output)

  if (effectiveView(index, format, output) === 'json') {
    const parsed = getParsed(index, output)
    if (parsed !== null) {
      return highlightJson(JSON.stringify(parsed, null, 2))
    }
    if (format === 'json') {
      return highlightJson(beautifyJson(output))
    }
  }

  switch (format) {
    case 'php-dump': {
      let result = escapeHtml(output)
      // Highlight class names (App\Models\User, Illuminate\...)
      result = result.replace(
        /([A-Z][a-zA-Z0-9]*(?:\\[A-Z][a-zA-Z0-9]*)+)/g,
        '<span class="text-cyan-400">$1</span>'
      )
      // Highlight object IDs like {#123
      result = result.replace(/(\{#\d+)/g, '<span class="text-zinc-500">$1</span>')
      // Highlight property arrows
      result = result.replace(
        /(\+[a-zA-Z_][a-zA-Z0-9_]*:)/g,
        '<span class="text-purple-400">$1</span>'
      )
      // Highlight array keys
      result = result.replace(
        /(&quot;[^&]*&quot;)(\s*=&gt;)/g,
        '<span class="text-amber-400">$1</span><span class="text-zinc-500">$2</span>'
      )
      // Highlight numeric indices
      result = result.replace(
        /^(\s*)(\d+)(\s*=&gt;)/gm,
        '$1<span class="text-zinc-500">$2</span><span class="text-zinc-500">$3</span>'
      )
      // Highlight string values
      result = result.replace(
        /=&gt;\s*(&quot;[^&]*&quot;)/g,
        '=&gt; <span class="text-emerald-400">$1</span>'
      )
      // Highlight numbers
      result = result.replace(
        /:\s*(-?\d+(?:\.\d+)?)\b/g,
        ': <span class="text-orange-400">$1</span>'
      )
      // Highlight null, true, false
      result = result.replace(/\b(null|true|false)\b/gi, '<span class="text-red-400">$1</span>')
      // Highlight array:N notation
      result = result.replace(/(array:\d+)/g, '<span class="text-blue-400">$1</span>')
      return result
    }
    case 'json':
      // Beautify JSON before highlighting
      return highlightJson(beautifyJson(output))
    case 'xml':
    case 'html':
      return highlightXml(output)
    default:
      return escapeHtml(output)
  }
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function highlightJson(output: string): string {
  let result = escapeHtml(output)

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

function highlightXml(output: string): string {
  let result = escapeHtml(output)

  // Highlight tags
  result = result.replace(
    /(&lt;\/?[a-zA-Z][a-zA-Z0-9-]*)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  // Highlight attributes (only on escaped attribute values, never on our own injected spans)
  result = result.replace(
    /(\s)([a-zA-Z][a-zA-Z0-9-]*)=(&quot;)/g,
    '$1<span class="text-purple-400">$2</span>=$3'
  )

  // Highlight attribute values
  result = result.replace(/=(&quot;[^&]*&quot;)/g, '=<span class="text-emerald-400">$1</span>')

  // Highlight closing >
  result = result.replace(/(\/?&gt;)/g, '<span class="text-cyan-400">$1</span>')

  return result
}

// Format label for display
const formatLabel = computed(() => {
  if (!singleOutput.value) return ''
  const rawFormat = detectBlockFormat(singleOutput.value)
  const labels: Record<string, string> = {
    plain: '',
    json: 'JSON',
    xml: 'XML',
    html: 'HTML',
    'php-dump': 'PHP',
    csv: 'CSV',
    sql: 'SQL'
  }
  const view = effectiveView(-1, rawFormat, singleOutput.value)
  if (view === 'json' && rawFormat !== 'json') return '~JSON'
  return labels[rawFormat] || ''
})

// Whether the single-output path has an auto-JSON toggle available
const canToggleSingleView = computed(() => {
  if (!singleOutput.value) return false
  const rawFormat = detectBlockFormat(singleOutput.value)
  return rawFormat !== 'json' && getParsed(-1, singleOutput.value) !== null
})

const singleViewIsJson = computed(() => {
  if (!singleOutput.value) return false
  const rawFormat = detectBlockFormat(singleOutput.value)
  return effectiveView(-1, rawFormat, singleOutput.value) === 'json'
})

function toggleSingleView() {
  if (!singleOutput.value) return
  toggleBlockView(-1, detectBlockFormat(singleOutput.value), singleOutput.value)
}

function blockHasToggle(output: string): boolean {
  const rawFormat = detectBlockFormat(output)
  return rawFormat !== 'json' && tryParseDataOnly(stripTinkerPrefix(output)) !== null
}

function blockIsJson(index: number, output: string): boolean {
  const rawFormat = detectBlockFormat(output)
  return effectiveView(index, rawFormat, output) === 'json'
}

// Open the whole output in the detail modal
function openDetailModal() {
  if (!plainText.value) return

  pushDetailModal(
    'output',
    {
      content: singleOutput.value || plainText.value,
      format: singleOutput.value ? detectBlockFormat(singleOutput.value) : 'plain'
    },
    'Output'
  )
}

// Open a specific block in the detail modal
function openBlockDetailModal(block: ViewBlock) {
  pushDetailModal(
    'output',
    {
      content: block.text,
      format: detectBlockFormat(block.text),
      expressionIndex: block.index ?? undefined,
      value: block.value
    },
    block.kind === 'expression' ? `Output #${block.index}` : 'Output'
  )
}

// Expose focus method
function focus() {
  outputRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <div class="flex flex-col h-full theme-bg-secondary">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 theme-bg-primary border-b theme-border"
    >
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium theme-text-muted uppercase tracking-wider">Output</span>
        <!-- Expand Icon -->
        <button
          class="w-5 h-5 flex items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="openDetailModal"
          :disabled="!plainText"
          title="Open in modal"
        >
          <Maximize2 class="w-3 h-3" />
        </button>
        <span
          v-if="formatLabel"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded theme-bg-tertiary theme-text-secondary"
          >{{ formatLabel }}</span
        >
      </div>
      <div class="flex items-center gap-2">
        <!-- Running state -->
        <template v-if="isExecuting">
          <span class="text-xs theme-text-secondary font-mono">Running… {{ elapsed }} s</span>
          <button
            class="h-6 px-2 flex items-center gap-1 rounded border border-red-500/40 text-red-400 text-xs hover:bg-red-500/10 transition-colors"
            @click="emit('cancel')"
            title="Cancel run"
          >
            <Square class="w-3 h-3" />
            Cancel
          </button>
        </template>
        <span v-else-if="finishedIn" class="text-xs theme-text-muted font-mono">{{
          finishedIn
        }}</span>

        <!-- Expand all / Collapse all (expression blocks) -->
        <button
          v-if="expressionBlocks.length > 1"
          class="w-7 h-6 flex items-center justify-center rounded border theme-border theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          @click="toggleAllBlocks"
          :title="allCollapsed ? 'Expand all' : 'Collapse all'"
        >
          <ChevronsUpDown v-if="allCollapsed" class="w-3.5 h-3.5" />
          <ChevronsDownUp v-else class="w-3.5 h-3.5" />
        </button>

        <!-- JSON/PHP Toggle (auto-converted dumps) -->
        <button
          v-if="canToggleSingleView"
          class="w-7 h-6 flex items-center justify-center rounded border theme-border theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
          :class="{ 'theme-accent-bg !border-transparent': singleViewIsJson }"
          :style="singleViewIsJson ? { color: 'var(--accent-text)' } : {}"
          @click.stop="toggleSingleView"
          :title="
            singleViewIsJson
              ? 'Showing as JSON — click for PHP dump'
              : 'Showing as PHP dump — click for JSON'
          "
        >
          <Braces class="w-3.5 h-3.5" />
        </button>

        <!-- View Toggle -->
        <div v-if="parsedData" class="flex items-center">
          <button
            class="w-7 h-6 flex items-center justify-center rounded border theme-border theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors"
            :class="{ 'theme-accent-bg !border-transparent': showAsTable }"
            :style="showAsTable ? { color: 'var(--accent-text)' } : {}"
            @click="viewMode = viewMode === 'raw' ? 'auto' : 'raw'"
            title="Toggle view mode"
          >
            <Table v-if="showAsTable" class="w-3.5 h-3.5" />
            <AlignLeft v-else class="w-3.5 h-3.5" />
          </button>
        </div>

        <!-- Which results to show -->
        <div
          class="flex items-center rounded border theme-border overflow-hidden"
          role="radiogroup"
          aria-label="Results to show"
        >
          <button
            v-for="mode in RESULT_MODES"
            :key="mode.value"
            class="h-6 px-2 text-[10px] font-medium uppercase tracking-wider transition-colors"
            :class="
              resultMode === mode.value
                ? 'theme-accent-bg text-accent-text'
                : 'theme-text-secondary hover:theme-bg-hover hover:theme-text-primary'
            "
            role="radio"
            :aria-checked="resultMode === mode.value"
            :title="mode.title"
            @click="setResultMode(mode.value)"
          >
            {{ mode.label }}
          </button>
        </div>

        <!-- Copy Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="copyOutput"
          :disabled="!plainText"
          title="Copy output"
        >
          <Copy class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
    <NoticeBar scope="output" />

    <!-- Content -->
    <div ref="outputRef" class="flex-1 overflow-auto p-3 outline-none" tabindex="-1">
      <!-- What went wrong, above everything else -->
      <div
        v-if="strip"
        class="mb-3 rounded-lg border px-3 py-2 flex items-start gap-2"
        :class="
          strip.tone === 'error'
            ? 'border-red-500/40 bg-red-500/10'
            : 'border-orange-500/40 bg-orange-500/10'
        "
      >
        <AlertTriangle
          class="w-4 h-4 mt-0.5 flex-shrink-0"
          :class="strip.tone === 'error' ? 'text-red-400' : 'text-orange-400'"
        />
        <div class="min-w-0 flex-1">
          <div
            class="text-sm font-medium"
            :class="strip.tone === 'error' ? 'text-red-400' : 'text-orange-400'"
          >
            {{ strip.text }}
          </div>
          <p
            v-if="result?.parseError"
            class="text-sm theme-text-primary mt-1 font-mono break-words"
          >
            {{ result.parseError.message }}
          </p>
          <ExceptionView v-else-if="result?.exception" :exception="result.exception" class="mt-2" />
          <p
            v-else-if="result?.stderr"
            class="text-sm theme-text-primary mt-1 font-mono whitespace-pre-wrap break-words"
          >
            {{ result.stderr }}
          </p>
        </div>
      </div>

      <p v-for="notice in result?.notices ?? []" :key="notice" class="mb-3 text-xs text-orange-400">
        {{ notice }}
      </p>

      <QueryTable v-if="showAsTable && parsedData" :data="parsedData" @copy="handleTableCopy" />
      <!-- Blocks: numbered expression results and the text the code printed, in order -->
      <div v-else-if="blocks.length > 0 && !singleOutput" class="space-y-2">
        <div
          v-for="block in blocks"
          :key="block.key"
          class="rounded-lg border overflow-hidden"
          :class="block.kind === 'warning' ? 'border-orange-500/40' : 'theme-border'"
          style="background: var(--bg-secondary)"
        >
          <!-- Expression header: number, source, collapse, JSON/PHP toggle -->
          <div
            v-if="block.kind === 'expression'"
            class="w-full px-3 py-2 theme-bg-tertiary border-b theme-border flex items-center gap-2 transition-colors text-left"
            :class="{ 'border-b-0': isBlockCollapsed(block.index!) }"
          >
            <button
              class="flex items-center gap-2 flex-1 min-w-0 hover:theme-bg-hover cursor-pointer"
              @click="toggleBlock(block.index!)"
            >
              <component
                :is="isBlockCollapsed(block.index!) ? ChevronRight : ChevronDown"
                class="w-3.5 h-3.5 theme-text-muted flex-shrink-0"
              />
              <span
                class="px-1.5 py-0.5 text-[10px] font-bold rounded theme-accent flex-shrink-0"
                style="background: color-mix(in srgb, var(--accent-color) 20%, transparent)"
              >
                {{ block.index }}
              </span>
              <code class="text-xs theme-text-secondary font-mono truncate flex-1 text-left">{{
                block.label
              }}</code>
            </button>
            <button
              v-if="blockHasToggle(block.text)"
              class="w-6 h-5 flex items-center justify-center rounded border theme-border theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors flex-shrink-0"
              :class="{
                'theme-accent-bg !border-transparent': blockIsJson(block.index!, block.text)
              }"
              :style="blockIsJson(block.index!, block.text) ? { color: 'var(--accent-text)' } : {}"
              @click.stop="toggleBlockView(block.index!, detectBlockFormat(block.text), block.text)"
              :title="
                blockIsJson(block.index!, block.text)
                  ? 'Showing as JSON — click for PHP dump'
                  : 'Showing as PHP dump — click for JSON'
              "
            >
              <Braces class="w-3 h-3" />
            </button>
          </div>
          <!-- A PHP warning, notice or deprecation, where it happened -->
          <div
            v-if="block.kind === 'warning'"
            class="px-3 py-2 flex items-start gap-2 bg-orange-500/10"
          >
            <AlertTriangle class="w-4 h-4 mt-0.5 flex-shrink-0 text-orange-400" />
            <div class="min-w-0 flex-1 text-sm">
              <span class="font-medium text-orange-400">{{ block.label }}</span>
              <span v-if="block.line" class="ml-2 text-xs theme-text-muted"
                >line {{ block.line }}</span
              >
              <p class="theme-text-primary font-mono whitespace-pre-wrap break-words mt-0.5">
                {{ block.text }}
              </p>
            </div>
          </div>
          <!-- Block content (collapsible for expressions) -->
          <pre
            v-else
            v-show="block.kind === 'output' || !isBlockCollapsed(block.index!)"
            class="p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary cursor-pointer hover:bg-white/5 transition-colors"
            v-html="
              block.kind === 'expression'
                ? highlightBlockOutput(block.index!, block.text)
                : escapeHtml(block.text)
            "
            @click="openBlockDetailModal(block)"
          ></pre>
        </div>
      </div>
      <!-- A run that only printed text -->
      <div v-else-if="singleOutput" class="cursor-pointer" @click="openDetailModal">
        <pre
          class="font-mono text-sm leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary"
          v-html="highlightedOutput"
        ></pre>
      </div>

      <p v-if="explicitButEmpty" class="text-sm theme-text-muted">
        Nothing was printed. Only printed output and <code class="font-mono">return</code> values
        are shown for this run.
        <button class="underline hover:theme-text-primary" @click="setResultMode('all')">
          Show every expression
        </button>
      </p>

      <details
        v-if="result?.stderr && (result.exception || result.parseError || result.status === 'ok')"
        class="mt-3"
      >
        <summary class="text-xs theme-text-muted cursor-pointer">stderr</summary>
        <pre
          class="mt-1 p-2 rounded theme-bg-tertiary font-mono text-xs whitespace-pre-wrap break-words theme-text-secondary"
          >{{ result.stderr }}</pre
        >
      </details>

      <div
        v-if="!hasContent && !isExecuting && !explicitButEmpty"
        class="flex items-center justify-center h-full theme-text-muted text-sm"
      >
        <span
          >Press
          <kbd
            class="px-1.5 py-0.5 mx-0.5 font-mono text-xs theme-bg-tertiary border theme-border rounded"
            >Cmd</kbd
          >
          +
          <kbd
            class="px-1.5 py-0.5 mx-0.5 font-mono text-xs theme-bg-tertiary border theme-border rounded"
            >Enter</kbd
          >
          to execute</span
        >
      </div>
    </div>
  </div>
</template>

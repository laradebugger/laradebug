<script setup lang="ts">
import { ref, nextTick, watch, computed, reactive } from 'vue'
import QueryTable from './QueryTable.vue'
import { Copy, Table, AlignLeft, ChevronDown, ChevronRight, Maximize2 } from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import type { OutputFormat } from '../../types'

const { pushDetailModal } = useModalStack()

const props = defineProps<{
  output: string
  error?: string
  outputFormat?: OutputFormat
}>()

const outputRef = ref<HTMLDivElement | null>(null)
const viewMode = ref<'auto' | 'raw' | 'table'>('auto')

// Scroll to top when output changes
watch(
  () => props.output,
  async () => {
    await nextTick()
    if (outputRef.value) {
      outputRef.value.scrollTop = 0
    }
  }
)

// Try to parse output as array/collection for table display
const parsedData = computed(() => {
  if (!props.output) return null

  try {
    // Tinker output often starts with "= " or "=> "
    let cleanOutput = props.output.trim()
    if (cleanOutput.startsWith('= ')) {
      cleanOutput = cleanOutput.slice(2)
    } else if (cleanOutput.startsWith('=> ')) {
      cleanOutput = cleanOutput.slice(3)
    }

    // Try to extract JSON-like array from the output
    const data = tryParseOutput(cleanOutput)

    if (Array.isArray(data) && data.length > 0) {
      // Check if it's an array of objects (table-like data)
      if (data.every((item) => typeof item === 'object' && item !== null && !Array.isArray(item))) {
        return data as Record<string, unknown>[]
      }
    }

    return null
  } catch {
    return null
  }
})

function tryParseOutput(output: string): unknown {
  // First try direct JSON parse
  try {
    return JSON.parse(output)
  } catch {
    // Not valid JSON
  }

  // Try to convert PHP array syntax to JSON
  if (output.includes('Illuminate\\Support\\Collection')) {
    const match = output.match(/all:\s*(\[[\s\S]*\])/m)
    if (match) {
      return tryParsePhpArray(match[1])
    }
  }

  if (output.startsWith('array:') || output.startsWith('[')) {
    return tryParsePhpArray(output)
  }

  return null
}

function tryParsePhpArray(str: string): unknown {
  try {
    let cleaned = str.replace(/^array:\d+\s*/, '')

    cleaned = cleaned
      .replace(/=>/g, ':')
      .replace(/\bnull\b/gi, 'null')
      .replace(/\btrue\b/gi, 'true')
      .replace(/\bfalse\b/gi, 'false')
      .replace(/,(\s*[}\]])/g, '$1')

    const bracketStart = cleaned.indexOf('[')
    const braceStart = cleaned.indexOf('{')

    if (bracketStart >= 0 || braceStart >= 0) {
      const start =
        bracketStart >= 0 && (braceStart < 0 || bracketStart < braceStart)
          ? bracketStart
          : braceStart

      let depth = 0
      let end = start
      const startChar = cleaned[start]
      const endChar = startChar === '[' ? ']' : '}'

      for (let i = start; i < cleaned.length; i++) {
        if (cleaned[i] === startChar) depth++
        if (cleaned[i] === endChar) depth--
        if (depth === 0) {
          end = i + 1
          break
        }
      }

      if (end > start) {
        cleaned = cleaned.slice(start, end)
      }
    }

    return JSON.parse(cleaned)
  } catch {
    return null
  }
}

const showAsTable = computed(() => {
  // Don't show as table if we have timeline blocks - let timeline view handle each block
  if (hasTimeline.value) return false
  if (viewMode.value === 'raw') return false
  if (viewMode.value === 'table') return parsedData.value !== null
  return parsedData.value !== null
})

function copyOutput() {
  navigator.clipboard.writeText(props.output)
}

function handleTableCopy(format: 'csv' | 'json') {
  console.log(`Copied as ${format}`)
}

// Timeline expression block interface
interface ExpressionBlock {
  index: number
  expression: string
  output: string
}

// Parse output into timeline blocks if it contains expression markers
const timelineBlocks = computed((): ExpressionBlock[] | null => {
  if (!props.output) return null

  // Check if output contains timeline markers
  const hasTimeline = /---\s*Expression\s*\d+:/.test(props.output)
  if (!hasTimeline) return null

  const blocks: ExpressionBlock[] = []
  // Split by expression markers, keeping the delimiters
  const parts = props.output.split(/(---\s*Expression\s*\d+:\s*.+?\s*---)/)

  let currentBlock: Partial<ExpressionBlock> | null = null

  for (const part of parts) {
    const trimmed = part.trim()
    if (!trimmed) continue

    // Check if this is a header
    const headerMatch = trimmed.match(/^---\s*Expression\s*(\d+):\s*(.+?)\s*---$/)
    if (headerMatch) {
      // Save previous block if exists
      if (currentBlock && currentBlock.expression) {
        blocks.push(currentBlock as ExpressionBlock)
      }
      // Start new block
      currentBlock = {
        index: parseInt(headerMatch[1]),
        expression: headerMatch[2],
        output: ''
      }
    } else if (currentBlock) {
      // This is output content
      currentBlock.output = (currentBlock.output || '') + trimmed
    }
  }

  // Save last block
  if (currentBlock && currentBlock.expression) {
    blocks.push(currentBlock as ExpressionBlock)
  }

  return blocks.length > 0 ? blocks : null
})

// Check if we have timeline view
const hasTimeline = computed(() => timelineBlocks.value !== null && timelineBlocks.value.length > 0)

// Track collapsed state for each block
const collapsedBlocks = reactive<Set<number>>(new Set())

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

// Reset collapsed state when output changes
watch(
  () => props.output,
  () => {
    collapsedBlocks.clear()
  }
)

// Syntax highlighting for different output formats
const highlightedOutput = computed(() => {
  if (!props.output) return ''
  if (props.error) return escapeHtml(props.output)

  // If we have timeline, don't use this - use timelineBlocks instead
  if (hasTimeline.value) return ''

  // Auto-detect format for single output
  const format = props.outputFormat || detectBlockFormat(props.output)

  switch (format) {
    case 'php-dump':
      return highlightPhpDump(props.output)
    case 'json':
      // Beautify JSON before highlighting
      return highlightJson(beautifyJson(props.output))
    case 'xml':
    case 'html':
      return highlightXml(props.output)
    default:
      return escapeHtml(props.output)
  }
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

// Highlight a single block's output (without timeline header processing)
function highlightBlockOutput(output: string): string {
  const format = detectBlockFormat(output)

  switch (format) {
    case 'php-dump': {
      let result = escapeHtml(output)
      // Apply PHP dump highlighting without timeline header processing
      // Highlight class names (App\Models\User, Illuminate\...)
      result = result.replace(
        /([A-Z][a-zA-Z0-9]*(?:\\\\[A-Z][a-zA-Z0-9]*)+)/g,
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

function highlightPhpDump(output: string): string {
  let result = escapeHtml(output)

  // Highlight timeline expression headers: --- Expression N: code ---
  result = result.replace(
    /^(---\s*Expression\s*\d+:\s*)(.+?)(\s*---)$/gm,
    '<div class="mt-4 mb-2 first:mt-0"><span class="text-amber-400 font-semibold">$1</span><span class="text-zinc-400 font-mono text-xs">$2</span><span class="text-amber-400 font-semibold">$3</span></div>'
  )

  // Highlight class names (App\Models\User, Illuminate\...)
  result = result.replace(
    /([A-Z][a-zA-Z0-9]*(?:\\[A-Z][a-zA-Z0-9]*)+)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  // Highlight object IDs like {#123
  result = result.replace(/(\{#\d+)/g, '<span class="text-zinc-500">$1</span>')

  // Highlight property arrows
  result = result.replace(/(\+[a-zA-Z_][a-zA-Z0-9_]*:)/g, '<span class="text-purple-400">$1</span>')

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

  // Highlight string values (quoted strings that aren't keys)
  result = result.replace(
    /=&gt;\s*(&quot;[^&]*&quot;)/g,
    '=&gt; <span class="text-emerald-400">$1</span>'
  )

  // Highlight numbers
  result = result.replace(/:\s*(-?\d+(?:\.\d+)?)\b/g, ': <span class="text-orange-400">$1</span>')

  // Highlight null, true, false
  result = result.replace(/\b(null|true|false)\b/gi, '<span class="text-red-400">$1</span>')

  // Highlight array:N notation
  result = result.replace(/(array:\d+)/g, '<span class="text-blue-400">$1</span>')

  return result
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

  // Highlight attributes
  result = result.replace(
    /(\s)([a-zA-Z][a-zA-Z0-9-]*)=/g,
    '$1<span class="text-purple-400">$2</span>='
  )

  // Highlight attribute values
  result = result.replace(/=(&quot;[^&]*&quot;)/g, '=<span class="text-emerald-400">$1</span>')

  // Highlight closing >
  result = result.replace(/(\/?&gt;)/g, '<span class="text-cyan-400">$1</span>')

  return result
}

// Format label for display
const formatLabel = computed(() => {
  const format = props.outputFormat || 'plain'
  const labels: Record<string, string> = {
    plain: '',
    json: 'JSON',
    xml: 'XML',
    html: 'HTML',
    'php-dump': 'PHP',
    csv: 'CSV',
    sql: 'SQL'
  }
  return labels[format] || ''
})

// Open output in detail modal
function openDetailModal() {
  if (!props.output) return

  pushDetailModal(
    'output',
    {
      content: props.output,
      format: props.outputFormat || 'plain'
    },
    'Output'
  )
}

// Open a specific timeline block in detail modal
function openBlockDetailModal(block: ExpressionBlock) {
  pushDetailModal(
    'output',
    {
      content: block.output,
      format: props.outputFormat || 'plain',
      expressionIndex: block.index
    },
    `Output #${block.index}`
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
          :disabled="!output"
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

        <!-- Copy Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded theme-text-secondary hover:theme-bg-hover hover:theme-text-primary transition-colors disabled:opacity-30"
          @click="copyOutput"
          :disabled="!output"
          title="Copy output"
        >
          <Copy class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div ref="outputRef" class="flex-1 overflow-auto p-3 outline-none" tabindex="-1">
      <QueryTable v-if="showAsTable && parsedData" :data="parsedData" @copy="handleTableCopy" />
      <!-- Timeline View for multiple expressions -->
      <div v-else-if="hasTimeline && timelineBlocks" class="space-y-2">
        <div
          v-for="block in timelineBlocks"
          :key="block.index"
          class="rounded-lg border theme-border overflow-hidden"
          style="background: var(--bg-secondary)"
        >
          <!-- Expression Header (clickable) -->
          <button
            class="w-full px-3 py-2 theme-bg-tertiary border-b theme-border flex items-center gap-2 hover:theme-bg-hover transition-colors cursor-pointer text-left"
            :class="{ 'border-b-0': isBlockCollapsed(block.index) }"
            @click="toggleBlock(block.index)"
          >
            <component
              :is="isBlockCollapsed(block.index) ? ChevronRight : ChevronDown"
              class="w-3.5 h-3.5 theme-text-muted flex-shrink-0"
            />
            <span
              class="px-1.5 py-0.5 text-[10px] font-bold rounded theme-accent flex-shrink-0"
              style="background: color-mix(in srgb, var(--accent-color) 20%, transparent)"
            >
              {{ block.index }}
            </span>
            <code class="text-xs theme-text-secondary font-mono truncate flex-1">{{
              block.expression
            }}</code>
          </button>
          <!-- Output Content (collapsible) -->
          <pre
            v-show="!isBlockCollapsed(block.index)"
            class="p-3 font-mono text-sm leading-relaxed whitespace-pre-wrap break-words m-0 theme-text-primary cursor-pointer hover:bg-white/5 transition-colors"
            v-html="highlightBlockOutput(block.output)"
            @click="openBlockDetailModal(block)"
          ></pre>
        </div>
      </div>
      <!-- Single output (non-timeline) -->
      <div v-else-if="output" class="cursor-pointer" @click="openDetailModal">
        <pre
          class="font-mono text-sm leading-relaxed whitespace-pre-wrap break-words m-0"
          :class="error ? 'text-red-400' : 'theme-text-primary'"
          v-html="highlightedOutput"
        ></pre>
      </div>
      <div v-else class="flex items-center justify-center h-full theme-text-muted text-sm">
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

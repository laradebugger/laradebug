<script setup lang="ts">
import { ref, nextTick, watch, computed } from 'vue'
import QueryTable from './QueryTable.vue'
import { Copy, Table, AlignLeft, Loader2 } from 'lucide-vue-next'
import type { OutputFormat } from '../../types'

const props = defineProps<{
  output: string
  isExecuting?: boolean
  error?: string
  outputFormat?: OutputFormat
}>()

const outputRef = ref<HTMLDivElement | null>(null)
const viewMode = ref<'auto' | 'raw' | 'table'>('auto')

// Auto-scroll to bottom when output changes
watch(() => props.output, async () => {
  await nextTick()
  if (outputRef.value) {
    outputRef.value.scrollTop = outputRef.value.scrollHeight
  }
})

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
      if (data.every(item => typeof item === 'object' && item !== null && !Array.isArray(item))) {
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
      const start = bracketStart >= 0 && (braceStart < 0 || bracketStart < braceStart)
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

// Syntax highlighting for different output formats
const highlightedOutput = computed(() => {
  if (!props.output) return ''
  if (props.error) return escapeHtml(props.output)

  const format = props.outputFormat || 'plain'

  switch (format) {
    case 'php-dump':
      return highlightPhpDump(props.output)
    case 'json':
      return highlightJson(props.output)
    case 'xml':
    case 'html':
      return highlightXml(props.output)
    default:
      return escapeHtml(props.output)
  }
})

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function highlightPhpDump(output: string): string {
  let result = escapeHtml(output)

  // Highlight class names (App\Models\User, Illuminate\...)
  result = result.replace(
    /([A-Z][a-zA-Z0-9]*(?:\\[A-Z][a-zA-Z0-9]*)+)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  // Highlight object IDs like {#123
  result = result.replace(
    /(\{#\d+)/g,
    '<span class="text-zinc-500">$1</span>'
  )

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

  // Highlight string values (quoted strings that aren't keys)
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
  result = result.replace(
    /\b(null|true|false)\b/gi,
    '<span class="text-red-400">$1</span>'
  )

  // Highlight array:N notation
  result = result.replace(
    /(array:\d+)/g,
    '<span class="text-blue-400">$1</span>'
  )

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
  result = result.replace(
    /:\s*(&quot;[^&]*&quot;)/g,
    ': <span class="text-emerald-400">$1</span>'
  )

  // Highlight numbers
  result = result.replace(
    /:\s*(-?\d+(?:\.\d+)?)\b/g,
    ': <span class="text-orange-400">$1</span>'
  )

  // Highlight booleans and null
  result = result.replace(
    /:\s*(true|false|null)\b/gi,
    ': <span class="text-red-400">$1</span>'
  )

  // Highlight brackets
  result = result.replace(
    /([\[\]{}])/g,
    '<span class="text-zinc-500">$1</span>'
  )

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
  result = result.replace(
    /=(&quot;[^&]*&quot;)/g,
    '=<span class="text-emerald-400">$1</span>'
  )

  // Highlight closing >
  result = result.replace(
    /(\/?&gt;)/g,
    '<span class="text-cyan-400">$1</span>'
  )

  return result
}

// Format label for display
const formatLabel = computed(() => {
  const format = props.outputFormat || 'plain'
  const labels: Record<string, string> = {
    'plain': '',
    'json': 'JSON',
    'xml': 'XML',
    'html': 'HTML',
    'php-dump': 'PHP',
    'csv': 'CSV',
    'sql': 'SQL'
  }
  return labels[format] || ''
})
</script>

<template>
  <div class="flex flex-col h-full bg-zinc-900">
    <!-- Header -->
    <div class="flex items-center justify-between px-3 py-1.5 bg-zinc-900 border-b border-zinc-800">
      <div class="flex items-center gap-2">
        <span class="text-xs font-medium text-zinc-500 uppercase tracking-wider">Output</span>
        <span
          v-if="formatLabel"
          class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-zinc-800 text-zinc-400"
        >{{ formatLabel }}</span>
      </div>
      <div class="flex items-center gap-2">
        <!-- View Toggle -->
        <div v-if="parsedData" class="flex items-center">
          <button
            class="w-7 h-6 flex items-center justify-center rounded border border-zinc-700 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors"
            :class="{ 'bg-amber-400 border-amber-400 text-zinc-900 hover:bg-amber-300 hover:text-zinc-900': showAsTable }"
            @click="viewMode = viewMode === 'raw' ? 'auto' : 'raw'"
            title="Toggle view mode"
          >
            <Table v-if="showAsTable" class="w-3.5 h-3.5" />
            <AlignLeft v-else class="w-3.5 h-3.5" />
          </button>
        </div>

        <!-- Executing Indicator -->
        <span v-if="isExecuting" class="flex items-center gap-1.5 text-xs text-amber-400">
          <Loader2 class="w-3 h-3 animate-spin" />
          Executing...
        </span>

        <!-- Copy Button -->
        <button
          class="w-6 h-6 flex items-center justify-center rounded text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-colors disabled:opacity-30"
          @click="copyOutput"
          :disabled="!output"
          title="Copy output"
        >
          <Copy class="w-3.5 h-3.5" />
        </button>
      </div>
    </div>

    <!-- Content -->
    <div ref="outputRef" class="flex-1 overflow-auto p-3">
      <QueryTable
        v-if="showAsTable && parsedData"
        :data="parsedData"
        @copy="handleTableCopy"
      />
      <pre
        v-else-if="output"
        class="font-mono text-sm leading-relaxed whitespace-pre-wrap break-words m-0"
        :class="error ? 'text-red-400' : 'text-zinc-300'"
        v-html="highlightedOutput"
      ></pre>
      <div v-else class="flex items-center justify-center h-full text-zinc-500 text-sm">
        <span>Press <kbd class="px-1.5 py-0.5 mx-0.5 font-mono text-xs bg-zinc-800 border border-zinc-700 rounded">Cmd</kbd> + <kbd class="px-1.5 py-0.5 mx-0.5 font-mono text-xs bg-zinc-800 border border-zinc-700 rounded">Enter</kbd> to execute</span>
      </div>
    </div>
  </div>
</template>

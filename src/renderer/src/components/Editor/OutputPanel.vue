<script setup lang="ts">
import { ref, nextTick, watch, computed } from 'vue'
import QueryTable from './QueryTable.vue'

const props = defineProps<{
  output: string
  isExecuting?: boolean
  error?: string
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
    // Laravel collections and arrays are printed in a specific format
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
  // Common patterns from Tinker output:
  // array:3 [...]  or  Illuminate\Support\Collection {#123 ...}

  // Check for Laravel Collection output
  if (output.includes('Illuminate\\Support\\Collection')) {
    const match = output.match(/all:\s*(\[[\s\S]*\])/m)
    if (match) {
      return tryParsePhpArray(match[1])
    }
  }

  // Check for array output
  if (output.startsWith('array:') || output.startsWith('[')) {
    return tryParsePhpArray(output)
  }

  return null
}

function tryParsePhpArray(str: string): unknown {
  try {
    // Remove "array:N " prefix
    let cleaned = str.replace(/^array:\d+\s*/, '')

    // Convert PHP array syntax to JSON
    cleaned = cleaned
      // Handle "=>" as ":"
      .replace(/=>/g, ':')
      // Handle PHP null
      .replace(/\bnull\b/gi, 'null')
      // Handle PHP true/false
      .replace(/\btrue\b/gi, 'true')
      .replace(/\bfalse\b/gi, 'false')
      // Remove trailing commas before ] or }
      .replace(/,(\s*[}\]])/g, '$1')

    // Try to extract the actual array portion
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
  // Auto mode: show table if we can parse it
  return parsedData.value !== null
})

function copyOutput() {
  navigator.clipboard.writeText(props.output)
}

function handleTableCopy(format: 'csv' | 'json') {
  // Toast notification could go here
  console.log(`Copied as ${format}`)
}
</script>

<template>
  <div class="output-panel">
    <div class="output-header">
      <span class="output-title">Output</span>
      <div class="output-actions">
        <div v-if="parsedData" class="view-toggle">
          <button
            class="toggle-btn"
            :class="{ active: viewMode === 'auto' || (!showAsTable && viewMode !== 'table') }"
            @click="viewMode = viewMode === 'raw' ? 'auto' : 'raw'"
            title="Toggle view mode"
          >
            <svg v-if="showAsTable" width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M0 2a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2zm15 2h-4v3h4V4zm0 4h-4v3h4V8zm0 4h-4v3h3a1 1 0 0 0 1-1v-2zm-5 3v-3H6v3h4zm-5 0v-3H1v2a1 1 0 0 0 1 1h3zm-4-4h4V8H1v3zm0-4h4V4H1v3zm5-3v3h4V4H6zm4 4H6v3h4V8z"/>
            </svg>
            <svg v-else width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M14 1a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1h12zM2 0a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V2a2 2 0 0 0-2-2H2z"/>
              <path d="M3 4h10v1H3V4zm0 3h10v1H3V7zm0 3h10v1H3v-1z"/>
            </svg>
          </button>
        </div>
        <span v-if="isExecuting" class="executing">
          <span class="spinner"></span>
          Executing...
        </span>
        <button
          class="btn-icon"
          @click="copyOutput"
          :disabled="!output"
          title="Copy output"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M4 2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V2zm2-1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V2a1 1 0 0 0-1-1H6zM2 5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1v-1h1v1a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1v1H2z"/>
          </svg>
        </button>
      </div>
    </div>
    <div ref="outputRef" class="output-content">
      <QueryTable
        v-if="showAsTable && parsedData"
        :data="parsedData"
        @copy="handleTableCopy"
      />
      <pre v-else-if="output" :class="{ 'has-error': error }">{{ output }}</pre>
      <div v-else class="output-placeholder">
        <span>Press <kbd>Cmd</kbd> + <kbd>Enter</kbd> to execute</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.output-panel {
  display: flex;
  flex-direction: column;
  background: var(--bg-secondary);
  border-top: 1px solid var(--border-color);
  min-height: 150px;
  max-height: 50%;
}

.output-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  background: var(--bg-tertiary);
}

.output-title {
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
}

.output-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.view-toggle {
  display: flex;
  align-items: center;
}

.toggle-btn {
  width: 28px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  background: transparent;
  border: 1px solid var(--border-color);
  color: var(--text-secondary);
  cursor: pointer;
  transition: all 0.15s ease;
}

.toggle-btn:hover {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.toggle-btn.active {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: white;
}

.executing {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--accent-color);
}

.spinner {
  width: 12px;
  height: 12px;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.btn-icon {
  width: 24px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 4px;
  color: var(--text-secondary);
  transition: all 0.15s ease;
}

.btn-icon:hover:not(:disabled) {
  background: var(--bg-secondary);
  color: var(--text-primary);
}

.btn-icon:disabled {
  opacity: 0.3;
}

.output-content {
  flex: 1;
  overflow: auto;
  padding: 12px;
}

.output-content pre {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  margin: 0;
  color: var(--success-color);
}

.output-content pre.has-error {
  color: var(--error-color);
}

.output-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-muted);
  font-size: 13px;
}

.output-placeholder kbd {
  display: inline-block;
  padding: 2px 6px;
  margin: 0 2px;
  font-family: var(--font-mono);
  font-size: 11px;
  background: var(--bg-tertiary);
  border: 1px solid var(--border-color);
  border-radius: 4px;
}
</style>

<script setup lang="ts">
import { ref, nextTick, watch, computed, onUnmounted } from 'vue'
import QueryTable from './QueryTable.vue'
import ExceptionView from '../UI/ExceptionView.vue'
import {
  Copy,
  Table,
  AlignLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Maximize2,
  AlertTriangle,
  Square,
  ChevronDown,
  Check
} from 'lucide-vue-next'
import { useModalStack } from '../../composables/useModalStack'
import { useSettingsStore } from '../../stores/settingsStore'
import { useAIStore } from '../../stores/aiStore'
import { shortModel } from '../../assistant/answer'
import { exceptionAttachment } from '../../assistant/context'
import AskButton from '../Assistant/AskButton.vue'
import type { ExecutionResult, ResultMode } from '@shared/types'
import { tryParseDataOnly } from '../../utils/bodySniffer'
import { viewBlocks, headline, type ViewBlock } from '../../utils/resultView'
import { collapsedLine } from '../../utils/ledger'
import { detectBlockFormat, highlightBlock, highlightJson } from '../../utils/highlight'
import MosaicPanel from '../Mosaic/MosaicPanel.vue'
import BaseModal from '../UI/BaseModal.vue'
import Ledger from '../Mosaic/Ledger.vue'

// The Output panel: the chrome, the header tools, what went wrong — the rows are the Ledger's
const { pushDetailModal } = useModalStack()
const settingsStore = useSettingsStore()
const aiStore = useAIStore()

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
const resultModeLabel = computed(
  () => RESULT_MODES.find((m) => m.value === resultMode.value)?.label ?? 'Auto'
)
// The modes live in a small menu under the chip, not three boxes in the header
const modeMenuOpen = ref(false)
const modeButton = ref<HTMLElement | null>(null)
function setResultMode(mode: ResultMode) {
  settingsStore.updateSettings({ resultMode: mode })
  modeMenuOpen.value = false
}

const props = defineProps<{
  result: ExecutionResult | null
  isExecuting: boolean
  startedAt: number | null
}>()

const emit = defineEmits<{ cancel: [] }>()

const outputRef = ref<HTMLDivElement | null>(null)
const ledgerRef = ref<InstanceType<typeof Ledger> | null>(null)
const viewMode = ref<'auto' | 'raw' | 'table'>('auto')
// The body format every row starts with; a row can override it for itself
const format = ref<'php' | 'json'>('php')

// What the panel shows: the blocks of the last run, and the strip that says what went wrong
const blocks = computed<ViewBlock[]>(() => viewBlocks(props.result))
const strip = computed(() => headline(props.result))
const hasTimeline = computed(() => blocks.value.some((b) => b.kind === 'expression'))
const resultCount = computed(() => blocks.value.filter((b) => b.kind === 'expression').length)
const lastLine = computed(() => collapsedLine(props.result))
// A run that only printed text renders like a single output, with the table view available
const singleOutput = computed(() =>
  blocks.value.length === 1 && blocks.value[0].kind === 'output' ? blocks.value[0].text : ''
)
const plainText = computed(() => props.result?.output ?? '')
// An explicit run that printed nothing shows an empty panel; say why
const explicitButEmpty = computed(
  () =>
    props.result?.status === 'ok' &&
    props.result.resultMode === 'explicit' &&
    blocks.value.length === 0
)
// Anything a finished run has to say keeps the panel open: rows, the strip, notices, the "nothing printed" line, stderr
const hasContent = computed(
  () =>
    blocks.value.length > 0 ||
    strip.value !== null ||
    (props.result?.notices.length ?? 0) > 0 ||
    explicitButEmpty.value ||
    !!props.result?.stderr
)

// Scroll to top when a new result lands; the scroller is the chrome's body, so bring our top into view
watch(
  () => props.result,
  async () => {
    await nextTick()
    outputRef.value?.scrollIntoView({ block: 'start' })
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
// A run the assistant made: the header says so, and its code (not the editor's) is one click away
const assistantRun = computed(() =>
  props.result?.source.kind === 'assistant' ? props.result.source : null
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

// A run that only printed text may be a list of rows: offer it as a table
const parsedData = computed(() => {
  if (!singleOutput.value) return null
  const data = tryParseDataOnly(stripTinkerPrefix(singleOutput.value))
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

// Printed text follows the format switch too: JSON when it parses, else the text as it is
const singleParsed = computed(() =>
  singleOutput.value ? tryParseDataOnly(stripTinkerPrefix(singleOutput.value)) : null
)
const canJsonSingle = computed(
  () => singleParsed.value !== null && singleParsed.value !== undefined
)
const highlightedOutput = computed(() => {
  if (!singleOutput.value) return ''
  if (format.value === 'json' && canJsonSingle.value) {
    return highlightJson(JSON.stringify(singleParsed.value, null, 2))
  }
  return highlightBlock(singleOutput.value, detectBlockFormat(singleOutput.value))
})

function copyOutput() {
  navigator.clipboard.writeText(plainText.value)
}

function handleTableCopy(format: 'csv' | 'json') {
  console.log(`Copied as ${format}`)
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

// Expose focus method
function focus() {
  if (ledgerRef.value) ledgerRef.value.focus()
  else outputRef.value?.focus()
}

defineExpose({ focus })
</script>

<template>
  <MosaicPanel
    id="output"
    title="Output"
    :count="resultCount"
    :has-content="hasContent || isExecuting"
    :last-line="lastLine"
    empty-hint="⌘↵ to run"
  >
    <template #extra>
      <template v-if="assistantRun">
        <span data-test="assistant-marker" class="theme-text-secondary"
          >assistant · {{ shortModel(assistantRun.model) }}</span
        >
        <button
          data-test="assistant-code"
          type="button"
          class="rounded px-1 theme-accent hover:brightness-125"
          title="The code the assistant ran"
          @click="aiStore.showRunCode(assistantRun.code, assistantRun.model)"
        >
          code ↗
        </button>
      </template>
      <span
        v-if="result?.source.kind === 'snippet'"
        data-test="snippet-marker"
        class="rounded px-1.5 text-[10.5px] theme-accent bg-[color-mix(in_srgb,var(--accent-color)_15%,transparent)]"
        >ran snippet · defaults</span
      >
      {{ finishedIn ?? '' }}
    </template>
    <template #tools>
      <template v-if="isExecuting">
        <span class="font-mono text-[11px] theme-text-secondary">Running… {{ elapsed }} s</span>
        <button
          type="button"
          class="flex h-5 items-center gap-1 rounded border border-[var(--error-color)]/40 px-1.5 text-[11px] text-[var(--error-color)] hover:bg-[var(--error-color)]/10"
          title="Cancel run"
          @click="emit('cancel')"
        >
          <Square class="h-3 w-3" />
          Cancel
        </button>
      </template>

      <!-- Body format for every row; a row's own toggle overrides it -->
      <div
        v-if="!singleOutput || canJsonSingle"
        class="flex items-center gap-0.5 text-[10px] font-medium uppercase tracking-wider"
        role="radiogroup"
        aria-label="Body format"
      >
        <button
          v-for="f in ['php', 'json'] as const"
          :key="f"
          :data-test="`format-${f}`"
          type="button"
          role="radio"
          :aria-checked="format === f"
          class="h-5 rounded px-1.5 uppercase"
          :class="
            format === f
              ? 'theme-bg-tertiary theme-accent'
              : 'theme-text-muted hover:theme-bg-hover hover:theme-text-primary'
          "
          @click="format = f"
        >
          {{ f }}
        </button>
      </div>

      <!-- Which results to show: a chip that opens the three modes, described -->
      <button
        ref="modeButton"
        data-test="result-mode"
        type="button"
        aria-haspopup="menu"
        :aria-expanded="modeMenuOpen"
        class="flex h-5 items-center gap-0.5 rounded px-1.5 text-[10px] font-medium uppercase tracking-wider theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        title="Which results to show"
        @click="modeMenuOpen = true"
      >
        {{ resultModeLabel }}
        <ChevronDown class="h-3 w-3" />
      </button>
      <BaseModal
        v-if="modeMenuOpen"
        :open="modeMenuOpen"
        title="Results to show"
        size="xs"
        :anchor-el="modeButton"
        initial-focus="[aria-checked=true]"
        @close="modeMenuOpen = false"
      >
        <div class="p-1.5" role="menu">
          <button
            v-for="mode in RESULT_MODES"
            :key="mode.value"
            :data-test="`result-mode-${mode.value}`"
            type="button"
            role="menuitemradio"
            :aria-checked="resultMode === mode.value"
            class="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left hover:theme-bg-hover"
            @click="setResultMode(mode.value)"
          >
            <Check
              class="mt-0.5 h-3.5 w-3.5 flex-none"
              :class="resultMode === mode.value ? 'theme-accent' : 'opacity-0'"
            />
            <span class="min-w-0">
              <span
                class="block text-xs"
                :class="resultMode === mode.value ? 'theme-text-primary' : 'theme-text-secondary'"
                >{{ mode.label }}</span
              >
              <span class="block text-[11px] leading-snug theme-text-muted">{{ mode.title }}</span>
            </span>
          </button>
        </div>
      </BaseModal>
      <!-- Expand all / Collapse all -->
      <button
        v-if="resultCount > 1"
        data-test="toggle-all"
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        :title="ledgerRef?.allCollapsed ? 'Expand all' : 'Collapse all'"
        @click="ledgerRef?.toggleAll()"
      >
        <ChevronsUpDown v-if="ledgerRef?.allCollapsed" class="h-3 w-3" />
        <ChevronsDownUp v-else class="h-3 w-3" />
      </button>

      <!-- Table / raw for a printed list of rows -->
      <button
        v-if="parsedData"
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        :class="{ 'theme-accent-bg': showAsTable }"
        :style="showAsTable ? { color: 'var(--accent-text)' } : {}"
        title="Toggle view mode"
        @click="viewMode = viewMode === 'raw' ? 'auto' : 'raw'"
      >
        <Table v-if="showAsTable" class="h-3 w-3" />
        <AlignLeft v-else class="h-3 w-3" />
      </button>

      <button
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary disabled:opacity-30"
        :disabled="!plainText"
        title="Copy output"
        aria-label="Copy output"
        @click="copyOutput"
      >
        <Copy class="h-3 w-3" />
      </button>
      <button
        v-if="singleOutput"
        type="button"
        class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        title="Open in modal"
        aria-label="Open in modal"
        @click="openDetailModal"
      >
        <Maximize2 class="h-3 w-3" />
      </button>
    </template>

    <div ref="outputRef" class="flex h-full flex-col outline-none" tabindex="-1">
      <!-- What went wrong, above everything else -->
      <div
        v-if="strip"
        class="m-3 mb-2 flex items-start gap-2 rounded-lg border px-3 py-2"
        :class="
          strip.tone === 'error'
            ? 'theme-err-line theme-err-soft'
            : 'theme-warn-line theme-warn-soft'
        "
      >
        <AlertTriangle
          class="mt-0.5 h-4 w-4 flex-shrink-0"
          :class="strip.tone === 'error' ? 'theme-err' : 'theme-warn'"
        />
        <div class="min-w-0 flex-1">
          <div
            class="text-sm font-medium"
            :class="strip.tone === 'error' ? 'theme-err' : 'theme-text-primary'"
          >
            {{ strip.text }}
          </div>
          <p
            v-if="result?.parseError"
            class="mt-1 break-words font-mono text-sm theme-text-primary"
          >
            {{ result.parseError.message }}
          </p>
          <div v-else-if="result?.exception" data-test="exception-ask" class="group relative mt-2">
            <ExceptionView :exception="result.exception" />
            <AskButton
              :attachment="() => exceptionAttachment(result!)"
              class="absolute right-2 top-2"
            />
          </div>
          <p
            v-else-if="result?.stderr"
            class="mt-1 whitespace-pre-wrap break-words font-mono text-sm theme-text-primary"
          >
            {{ result.stderr }}
          </p>
        </div>
      </div>

      <p
        v-for="notice in result?.notices ?? []"
        :key="notice"
        class="mx-3 mb-2 text-xs text-[var(--warning-color)]"
      >
        {{ notice }}
      </p>

      <QueryTable v-if="showAsTable && parsedData" :data="parsedData" @copy="handleTableCopy" />
      <!-- A run that only printed text -->
      <div
        v-else-if="singleOutput"
        data-test="single-output"
        class="cursor-pointer p-3"
        @click="openDetailModal"
      >
        <pre
          class="m-0 whitespace-pre-wrap break-words font-mono text-sm leading-relaxed theme-text-primary"
          v-html="highlightedOutput"
        ></pre>
      </div>
      <Ledger v-else ref="ledgerRef" :result="result" :format="format" />

      <p v-if="explicitButEmpty" class="p-3 text-sm theme-text-muted">
        Nothing was printed. Only printed output and <code class="font-mono">return</code> values
        are shown for this run.
        <button class="underline hover:theme-text-primary" @click="setResultMode('all')">
          Show every expression
        </button>
      </p>

      <details
        v-if="result?.stderr && (result.exception || result.parseError || result.status === 'ok')"
        class="mx-3 mt-3"
      >
        <summary class="cursor-pointer text-xs theme-text-muted">stderr</summary>
        <pre
          class="mt-1 whitespace-pre-wrap break-words rounded p-2 font-mono text-xs theme-bg-tertiary theme-text-secondary"
          >{{ result.stderr }}</pre
        >
      </details>
    </div>
  </MosaicPanel>
</template>

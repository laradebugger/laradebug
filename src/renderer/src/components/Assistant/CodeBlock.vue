<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Copy,
  Check,
  Play,
  FileCode,
  ArrowDownToLine,
  ArrowUpRight,
  Replace as ReplaceIcon
} from 'lucide-vue-next'
import type { RunRecord } from '../../stores/aiStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { highlightCode } from '../../assistant/markdown'
import { describeRun } from '../../assistant/toolGroup'

// A fenced block of an answer: `#1 · PHP`, Copy · Insert · Run (Apply to a named file), the
// code coloured, and under it what happened when it ran
const props = defineProps<{
  index: number
  code: string
  language: string
  file: string | null
  open: boolean // false while the fence is still streaming: no buttons yet
  ran: RunRecord | null
  ledgerRunId: string | null
  busy: boolean // a run is executing: Run waits
}>()
const emit = defineEmits<{
  insert: [code: string]
  replace: [code: string]
  run: [code: string]
  apply: [file: string, code: string]
}>()

const mosaic = useMosaicStore()
const html = computed(() => highlightCode(props.code, props.language))
const canRun = computed(() => props.language === 'php')
const fileName = computed(() => props.file?.split('/').pop() ?? '')
const ranLine = computed(() => (props.ran ? `Ran · ${describeRun(props.ran.result)}` : ''))
// The arrow follows into the ledger only while that run is the one it shows
const ranIndex = computed(() => {
  if (!props.ran || props.ran.result.runId !== props.ledgerRunId) return null
  const first = props.ran.result.blocks.find((b) => b.kind === 'expression')
  return first && first.kind === 'expression' ? first.index : null
})

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
async function copy(): Promise<void> {
  await navigator.clipboard.writeText(props.code)
  copied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div data-test="code-block" class="code-block overflow-hidden rounded-md border theme-border">
    <div class="flex h-7 items-center gap-2 px-2.5 text-[11px] theme-bg-secondary">
      <span data-test="block-label" class="flex min-w-0 items-center gap-1.5 font-mono">
        <span class="theme-accent">#{{ index }}</span>
        <span class="theme-text-muted">·</span>
        <span class="theme-text-muted">{{ language.toUpperCase() }}</span>
        <span v-if="file" class="truncate theme-text-muted" :title="file">→ {{ file }}</span>
      </span>
      <span v-if="open" class="ml-auto flex flex-none items-center gap-0.5">
        <button
          data-test="block-copy"
          type="button"
          class="flex h-5 items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          @click="copy"
        >
          <Check v-if="copied" class="h-3 w-3 text-success" />
          <Copy v-else class="h-3 w-3" />
          {{ copied ? 'Copied' : 'Copy' }}
        </button>
        <button
          data-test="block-insert"
          type="button"
          class="flex h-5 items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Insert at the cursor in the editor"
          @click="emit('insert', code)"
        >
          <ArrowDownToLine class="h-3 w-3" /> Insert
        </button>
        <button
          v-if="canRun"
          data-test="block-replace"
          type="button"
          class="flex h-5 items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Replace the code in the editor with this block (⌘Z brings the old code back)"
          @click="emit('replace', code)"
        >
          <ReplaceIcon class="h-3 w-3" /> Replace
        </button>
        <button
          v-if="file"
          data-test="block-apply"
          type="button"
          class="flex h-5 items-center gap-1 rounded px-1.5 theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          :title="`Write this block to ${file}`"
          @click="emit('apply', file!, code)"
        >
          <FileCode class="h-3 w-3" /> Apply to {{ fileName }}
        </button>
        <button
          v-if="canRun"
          data-test="block-run"
          type="button"
          class="flex h-5 items-center gap-1 rounded px-1.5 font-semibold theme-accent hover:theme-bg-hover disabled:opacity-50"
          :disabled="busy"
          title="Run in Tinker as the assistant's run"
          @click="emit('run', code)"
        >
          <Play class="h-3 w-3" /> Run
        </button>
      </span>
    </div>
    <pre
      data-test="block-code"
      class="m-0 overflow-x-auto px-3 py-2 font-mono text-[11.5px] leading-[18px] theme-bg-primary"
    ><code class="hljs" v-html="html"></code></pre>
    <div
      v-if="ranLine"
      data-test="ran-line"
      class="flex h-6 items-center gap-1.5 border-t theme-border px-2.5 font-mono text-[11px] theme-text-muted"
    >
      <span>{{ ranLine }}</span>
      <button
        v-if="ranIndex !== null"
        data-test="ran-follow"
        type="button"
        class="flex h-4 items-center rounded px-1 theme-accent hover:brightness-125"
        title="Show the result in the ledger"
        @click="mosaic.follow({ kind: 'block', index: ranIndex })"
      >
        <ArrowUpRight class="h-3 w-3" />
      </button>
    </div>
  </div>
</template>

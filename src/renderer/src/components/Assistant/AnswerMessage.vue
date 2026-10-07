<script setup lang="ts">
import { computed, ref } from 'vue'
import { Copy, Check, RotateCcw } from 'lucide-vue-next'
import type { AIMessage } from '@shared/types'
import type { RunRecord } from '../../stores/aiStore'
import { splitAnswer, normalizeCode, shortModel } from '../../assistant/answer'
import { renderMarkdown } from '../../assistant/markdown'
import {
  parseReferences,
  parseRef,
  type ReferenceScope,
  type Reference
} from '../../assistant/references'
import CodeBlock from './CodeBlock.vue'

// One answer: its text and code in order, references as chips, a footer that says what it cost
const props = defineProps<{
  message: AIMessage
  streaming: boolean
  canRetry: boolean
  runs: RunRecord[]
  ledgerRunId: string | null
  scope: ReferenceScope
  busy?: boolean
}>()
const emit = defineEmits<{
  insert: [code: string]
  replace: [code: string]
  run: [code: string, messageId: string]
  apply: [file: string, code: string]
  retry: []
  reference: [ref: Reference]
}>()

interface Rendered {
  key: string
  kind: 'text' | 'code'
  html?: string
  code?: string
  language?: string
  file?: string | null
  open?: boolean
  index?: number
  ran?: RunRecord | null
}

// Each run is matched to the first block with its code; a second identical block gets nothing
const segments = computed<Rendered[]>(() => {
  const used = new Set<string>()
  let index = 0
  return splitAnswer(props.message.content).map((s, i) => {
    if (s.kind === 'text') {
      return {
        key: `t${i}`,
        kind: 'text',
        html: parseReferences(renderMarkdown(s.markdown), props.scope)
      }
    }
    index++
    const code = normalizeCode(s.code)
    const ran = props.runs.find((r) => !used.has(r.runId) && normalizeCode(r.code) === code) ?? null
    if (ran) used.add(ran.runId)
    return {
      key: `c${i}`,
      kind: 'code',
      code: s.code,
      language: s.language,
      file: s.file,
      open: s.open && !props.streaming,
      index,
      ran
    }
  })
})

const meta = computed(() => {
  const m = props.message.meta
  if (!m) return ''
  const parts: string[] = []
  if (m.model) parts.push(shortModel(m.model))
  parts.push(m.ms < 1000 ? `${(m.ms / 1000).toFixed(1)} s` : `${Math.round(m.ms / 1000)} s`)
  if (m.tokens !== undefined) {
    parts.push(`${m.tokens >= 1000 ? `${(m.tokens / 1000).toFixed(1)}k` : m.tokens} tokens`)
  }
  return parts.join(' · ')
})

// Chips are the app's own buttons inside v-html; one listener on the text finds them. Only a
// <button> counts: the sanitizer never lets the model write one, so nothing it says can pose as a chip
function onTextClick(event: MouseEvent): void {
  const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
    'button.ref-chip[data-ref]'
  )
  if (!target) return
  const ref = parseRef(target.dataset.ref ?? '')
  if (ref) emit('reference', ref)
}

const copied = ref(false)
let copiedTimer: ReturnType<typeof setTimeout> | null = null
async function copyAnswer(): Promise<void> {
  await navigator.clipboard.writeText(props.message.content)
  copied.value = true
  if (copiedTimer) clearTimeout(copiedTimer)
  copiedTimer = setTimeout(() => (copied.value = false), 2000)
}
</script>

<template>
  <div
    data-test="answer"
    class="answer rounded-lg border theme-border p-3 text-[13px] leading-[1.55] theme-bg-primary theme-text-primary"
  >
    <div data-test="answer-body" class="flex flex-col gap-2.5">
      <template v-for="s in segments" :key="s.key">
        <div
          v-if="s.kind === 'text'"
          data-test="answer-text"
          class="answer-text"
          @click="onTextClick"
          v-html="s.html"
        ></div>
        <CodeBlock
          v-else
          :index="s.index!"
          :code="s.code!"
          :language="s.language!"
          :file="s.file ?? null"
          :open="s.open!"
          :ran="s.ran ?? null"
          :ledger-run-id="ledgerRunId"
          :busy="busy ?? false"
          @insert="(code) => emit('insert', code)"
          @replace="(code) => emit('replace', code)"
          @run="(code) => emit('run', code, message.id)"
          @apply="(file, code) => emit('apply', file, code)"
        />
      </template>
    </div>
    <div
      v-if="!streaming"
      data-test="answer-footer"
      class="mt-2.5 flex h-6 items-center gap-1 border-t theme-border pt-2 text-[11px] theme-text-muted"
    >
      <button
        data-test="answer-copy"
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 hover:theme-bg-hover hover:theme-text-primary"
        title="Copy the answer as markdown"
        @click="copyAnswer"
      >
        <Check v-if="copied" class="h-3 w-3 text-success" />
        <Copy v-else class="h-3 w-3" />
        {{ copied ? 'Copied' : 'Copy' }}
      </button>
      <button
        v-if="canRetry"
        data-test="answer-retry"
        type="button"
        class="flex h-5 items-center gap-1 rounded px-1.5 hover:theme-bg-hover hover:theme-text-primary"
        title="Ask the same question again"
        @click="emit('retry')"
      >
        <RotateCcw class="h-3 w-3" /> Retry
      </button>
      <span v-if="meta" data-test="answer-meta" class="ml-auto font-mono">{{ meta }}</span>
    </div>
  </div>
</template>

<style>
/* The answer's markdown and highlighted code, in the theme's colours */
.answer .answer-text p {
  margin: 0.4em 0;
}
.answer .answer-text p:first-child {
  margin-top: 0;
}
.answer .answer-text p:last-child {
  margin-bottom: 0;
}
.answer .answer-text code {
  background: var(--bg-secondary);
  padding: 0.1em 0.35em;
  border-radius: 0.25rem;
  font-size: 0.9em;
  font-family: 'Geist Mono', Menlo, monospace;
}
.answer .answer-text ul,
.answer .answer-text ol {
  margin: 0.4em 0;
  padding-left: 1.4em;
}
.answer .answer-text ul {
  list-style: disc;
}
.answer .answer-text ol {
  list-style: decimal;
}
.answer .answer-text li {
  margin: 0.2em 0;
}
.answer .answer-text h1,
.answer .answer-text h2,
.answer .answer-text h3,
.answer .answer-text h4 {
  margin: 0.9em 0 0.4em;
  font-weight: 600;
  line-height: 1.3;
}
.answer .answer-text h1:first-child,
.answer .answer-text h2:first-child,
.answer .answer-text h3:first-child {
  margin-top: 0;
}
.answer .answer-text h1 {
  font-size: 1.2em;
}
.answer .answer-text h2 {
  font-size: 1.1em;
}
.answer .answer-text h3,
.answer .answer-text h4 {
  font-size: 1em;
}
.answer .answer-text blockquote {
  border-left: 2px solid var(--border-color);
  padding-left: 0.8em;
  margin: 0.6em 0;
  color: var(--text-muted);
}
.answer .answer-text a {
  color: var(--accent-color);
  text-decoration: underline;
}
.answer .answer-text hr {
  border: none;
  border-top: 1px solid var(--border-color);
  margin: 0.8em 0;
}
.answer .answer-text table {
  width: 100%;
  border-collapse: collapse;
  margin: 0.6em 0;
  font-size: 0.92em;
}
.answer .answer-text th,
.answer .answer-text td {
  border: 1px solid var(--border-color);
  padding: 0.35em 0.6em;
  text-align: left;
}
.answer .answer-text th {
  background: var(--bg-secondary);
  font-weight: 600;
}
/* A reference the model made: `query 1`, `#2`, `line 5` — looks like a trace chip */
.answer button.ref-chip {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  margin: 0 1px;
  border-radius: 4px;
  font-family: var(--font-sans);
  font-size: 10px;
  line-height: 1;
  vertical-align: 1px;
  color: var(--accent-color);
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}
.answer button.ref-chip:hover {
  filter: brightness(1.25);
}

/* highlight.js tokens for the answer's blocks and cards */
.answer .hljs,
.tool-card .hljs,
.run-code .hljs {
  color: var(--text-primary);
  background: transparent;
}
.answer .hljs-comment,
.tool-card .hljs-comment,
.run-code .hljs-comment {
  color: var(--text-muted);
  font-style: italic;
}
.answer .hljs-keyword,
.tool-card .hljs-keyword,
.run-code .hljs-keyword {
  color: var(--hl-keyword);
}
.answer .hljs-string,
.tool-card .hljs-string,
.run-code .hljs-string {
  color: var(--hl-string);
}
.answer .hljs-number,
.tool-card .hljs-number,
.run-code .hljs-number {
  color: var(--hl-number);
}
.answer .hljs-literal,
.tool-card .hljs-literal,
.run-code .hljs-literal {
  color: var(--hl-const);
}
.answer .hljs-title,
.answer .hljs-title.class_,
.tool-card .hljs-title,
.run-code .hljs-title {
  color: var(--hl-class);
}
.answer .hljs-variable,
.answer .hljs-attr,
.tool-card .hljs-variable,
.run-code .hljs-variable {
  color: var(--hl-key);
}
.answer .hljs-built_in,
.tool-card .hljs-built_in,
.run-code .hljs-built_in {
  color: var(--hl-link);
}
.answer .hljs-meta,
.tool-card .hljs-meta,
.run-code .hljs-meta {
  color: var(--text-secondary);
}
</style>

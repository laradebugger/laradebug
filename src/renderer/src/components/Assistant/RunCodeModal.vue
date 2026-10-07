<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { Copy, Check, ArrowDownToLine } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { highlightCode } from '../../assistant/markdown'
import { shortModel } from '../../assistant/answer'

// The code of an assistant run, read-only: the editor shows the user's code, not this, so
// `line N` chips and the Output header's `code ↗` land here
const props = defineProps<{ code: string; model: string; line: number | null }>()
const emit = defineEmits<{ close: []; insert: [code: string] }>()

const rootRef = ref<HTMLElement | null>(null)
const title = computed(() => `Code the assistant ran · ${shortModel(props.model)}`)
// Highlighted as one piece, then cut at the newlines: hljs's PHP tokens do not span lines
const lines = computed(() => highlightCode(props.code, 'php').split('\n'))

onMounted(async () => {
  await nextTick()
  rootRef.value?.querySelector('.line-hit')?.scrollIntoView({ block: 'center' })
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
  <BaseModal
    :open="true"
    :title="title"
    size="md"
    @close="emit('close')"
    @confirm="emit('insert', code)"
  >
    <div ref="rootRef" class="run-code p-3">
      <pre
        class="m-0 overflow-x-auto rounded-md border theme-border font-mono text-[11.5px] leading-[20px] theme-bg-primary"
      ><div
          v-for="(html, i) in lines"
          :key="i"
          data-test="code-line"
          class="flex"
          :class="{ 'line-hit': line === i + 1 }"
        ><span class="w-10 flex-none select-none pr-3 text-right theme-text-muted">{{ i + 1 }}</span><code class="hljs min-w-0 flex-1 pr-3" v-html="html"></code></div></pre>
    </div>
    <template #footer>
      <button
        data-test="code-copy"
        type="button"
        class="flex h-7 items-center gap-1.5 rounded border theme-border px-2.5 text-xs theme-text-secondary hover:theme-text-primary"
        @click="copy"
      >
        <Check v-if="copied" class="h-3 w-3 text-success" />
        <Copy v-else class="h-3 w-3" />
        {{ copied ? 'Copied' : 'Copy' }}
      </button>
      <button
        data-test="code-insert"
        type="button"
        class="flex h-7 items-center gap-1.5 rounded px-2.5 text-xs font-semibold theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        title="Insert at the cursor in the editor"
        @click="emit('insert', code)"
      >
        <ArrowDownToLine class="h-3 w-3" /> Insert
        <kbd class="font-mono text-[10px] opacity-60">⌘↵</kbd>
      </button>
    </template>
  </BaseModal>
</template>

<style>
.run-code .line-hit {
  background: color-mix(in srgb, var(--accent-color) var(--accent-soft-pct), transparent);
}
</style>

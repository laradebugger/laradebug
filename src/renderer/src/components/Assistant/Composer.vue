<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Send, Slash } from 'lucide-vue-next'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import { slashActions, type SlashAction } from '../../assistant/actions'
import ContextChips from './ContextChips.vue'
import SlashMenu from './SlashMenu.vue'
import ModelPicker from './ModelPicker.vue'

// Three rows: the chips, the question, the controls
const ai = useAI()
const store = useAIStore()
const text = ref('')
const inputRef = ref<HTMLTextAreaElement | null>(null)
const slashRef = ref<InstanceType<typeof SlashMenu> | null>(null)
const pickerRef = ref<InstanceType<typeof ModelPicker> | null>(null)

const busy = computed(() => store.isWaiting || store.isStreaming)
const ready = computed(() => ai.isEnabled.value && ai.isConfigured.value)
const slashOpen = computed(() => text.value.startsWith('/') && !text.value.includes(' '))
const slashQuery = computed(() => text.value.slice(1))
const actions = computed(() => slashActions(ai.chips.value))
const focusedLabel = computed(() => ai.chips.value.find((c) => !c.automatic && !c.sticky)?.label)
const placeholder = computed(() =>
  busy.value
    ? 'Queue a follow-up… (sent when it finishes)'
    : focusedLabel.value
      ? `Ask about ${focusedLabel.value}…`
      : 'Ask about this run, or type / for an action'
)

function resize() {
  const el = inputRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, window.innerHeight * 0.4)}px`
}
watch(text, () => nextTick(resize))

function send() {
  const t = text.value.trim()
  if (!t) return
  text.value = ''
  ai.sendOrQueue(t)
}
function pick(action: SlashAction) {
  text.value = ''
  if (action.prompt === null) {
    ai.newConversation()
    return
  }
  // While a turn runs the action waits like any other message; two turns at once would interleave
  ai.sendOrQueue(action.description, action.prompt)
}
// An error or Stop hands a queued message back
watch(
  () => store.restoredText,
  (restored) => {
    if (restored !== null) {
      text.value = store.takeRestoredText() ?? ''
      nextTick(focus)
    }
  }
)
function onKeydown(e: KeyboardEvent) {
  if (slashOpen.value) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      slashRef.value?.move(1)
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      slashRef.value?.move(-1)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      slashRef.value?.pickActive()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      text.value = ''
      return
    }
  }
  if (e.key === 'Escape' && busy.value) {
    e.preventDefault()
    ai.cancelStream()
    return
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    send()
  }
}
function focus() {
  inputRef.value?.focus()
}
function openSlash() {
  text.value = '/'
  focus()
}
defineExpose({ focus, openModelPicker: () => pickerRef.value?.open() })
</script>

<template>
  <div class="border-t theme-border theme-bg-primary">
    <ContextChips />
    <div
      v-if="store.queued"
      data-test="composer-queued"
      class="mx-3 mt-2 flex items-center gap-2 rounded px-2 py-1 text-xs theme-bg-tertiary theme-text-muted"
    >
      <span class="min-w-0 truncate">{{ store.queued.text }}</span>
      <span class="ml-auto flex-none">queued</span>
      <button
        type="button"
        class="flex-none hover:theme-text-primary"
        aria-label="Drop the queued message"
        @click="store.setQueued(null)"
      >
        ×
      </button>
    </div>
    <div class="relative px-3 pt-2">
      <SlashMenu
        v-if="slashOpen"
        ref="slashRef"
        :query="slashQuery"
        :actions="actions"
        class="absolute bottom-full left-3 right-3 mb-1"
        @pick="pick"
      />
      <textarea
        ref="inputRef"
        v-model="text"
        data-test="composer-input"
        rows="1"
        :placeholder="placeholder"
        :disabled="!ready"
        class="w-full resize-none rounded-lg border theme-border theme-bg-tertiary px-2 py-1.5 text-sm leading-5 theme-text-primary placeholder:theme-text-muted focus:outline-none disabled:opacity-50"
        @keydown="onKeydown"
      />
    </div>
    <div class="flex items-center gap-2 px-3 pb-2 pt-1">
      <button
        data-test="slash-button"
        type="button"
        class="flex h-6 items-center gap-1 rounded px-1.5 text-[11px] theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
        title="Actions"
        @click="openSlash"
      >
        <Slash class="h-3 w-3" />
        actions
      </button>
      <ModelPicker ref="pickerRef" />
      <button
        data-test="composer-send"
        type="button"
        class="ml-auto flex h-6 items-center gap-1 rounded theme-accent-bg px-2 text-[11px] font-medium disabled:opacity-50"
        :style="{ color: 'var(--accent-text)' }"
        :disabled="!text.trim() || !ready"
        @click="send"
      >
        <Send class="h-3 w-3" />
        send
      </button>
    </div>
  </div>
</template>

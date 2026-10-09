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
// The text lives in the store, so it survives the column moving between the code and the drawer
const text = computed({
  get: () => store.draft,
  set: (v: string) => {
    store.draft = v
  }
})
const inputRef = ref<HTMLTextAreaElement | null>(null)
const slashRef = ref<InstanceType<typeof SlashMenu> | null>(null)
const pickerRef = ref<InstanceType<typeof ModelPicker> | null>(null)

const busy = computed(() => store.isWaiting || store.isStreaming)
const ready = computed(() => ai.isEnabled.value && ai.isConfigured.value)
// Files from disk count as something to send: an image on its own is a question
const hasFiles = computed(() =>
  store.focused.some((c) => ['diskFile', 'image', 'pdf'].includes(c.attachment.kind))
)
// Files dragged over the composer: the box shows where they will land. Only files: a text drag
// (a selection from the editor) is left to the textarea. A depth count, because moving onto the
// textarea fires dragleave on the box before the dragenter of its child.
const dragging = ref(false)
let depth = 0
const hasFilesIn = (e: DragEvent) => !!e.dataTransfer?.types?.includes('Files')
function onDragEnter(event: DragEvent) {
  if (!hasFilesIn(event)) return
  depth++
  dragging.value = true
}
function onDragOver(event: DragEvent) {
  if (hasFilesIn(event)) event.preventDefault()
}
function onDragLeave(event: DragEvent) {
  if (!hasFilesIn(event)) return
  depth = Math.max(0, depth - 1)
  if (depth === 0) dragging.value = false
}
function onDrop(event: DragEvent) {
  if (!hasFilesIn(event)) return
  event.preventDefault()
  depth = 0
  dragging.value = false
  const files = [...(event.dataTransfer?.files ?? [])]
  if (files.length) void ai.attachDroppedFiles(files)
}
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
  if (!t && !hasFiles.value) return
  text.value = ''
  ai.sendOrQueue(t || 'See the attached files.')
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
  // An input method is still composing: Enter picks a candidate, it does not send
  if (e.isComposing || e.keyCode === 229) return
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
  <!-- The composer card: chips, then the input box with its own controls row, as on the board -->
  <div class="border-t theme-border p-3 theme-bg-secondary">
    <div class="flex flex-col gap-2 rounded-lg">
      <ContextChips />
      <div
        v-if="store.queued"
        data-test="composer-queued"
        class="flex h-[22px] items-center gap-2 rounded-full border theme-border px-2 text-[11px] theme-bg-primary theme-text-muted"
      >
        <span class="min-w-0 truncate">{{ store.queued.text }}</span>
        <span class="ml-auto flex-none text-[10px] uppercase tracking-[.08em]">queued</span>
        <button
          type="button"
          class="btn-quiet grid h-4 w-4 flex-none place-items-center rounded-full"
          aria-label="Drop the queued message"
          @click="store.setQueued(null)"
        >
          ×
        </button>
      </div>
      <div
        data-test="composer-box"
        class="relative rounded-lg border theme-edge theme-bg-primary focus-within:theme-edge-focus"
        :class="dragging ? 'theme-edge-focus' : ''"
        @dragenter="onDragEnter"
        @dragover="onDragOver"
        @dragleave="onDragLeave"
        @drop="onDrop"
      >
        <SlashMenu
          v-if="slashOpen"
          ref="slashRef"
          :query="slashQuery"
          :actions="actions"
          class="absolute bottom-full left-0 right-0 mb-1.5"
          @pick="pick"
        />
        <textarea
          ref="inputRef"
          v-model="text"
          data-test="composer-input"
          rows="1"
          :placeholder="placeholder"
          :disabled="!ready"
          class="block min-h-[44px] w-full resize-none bg-transparent px-3 py-2.5 text-[13px] leading-5 theme-text-primary placeholder:theme-text-muted focus:outline-none disabled:opacity-50"
          @keydown="onKeydown"
        />
        <div
          class="flex h-8 items-center gap-1 border-t theme-border pl-1.5 pr-1.5 text-[11px] theme-text-muted"
        >
          <button
            data-test="slash-button"
            type="button"
            class="btn-quiet flex h-6 items-center gap-1 rounded px-1.5"
            title="Actions (type / in the box)"
            @click="openSlash"
          >
            <Slash class="h-[13px] w-[13px]" />
            actions
          </button>
          <span class="ml-auto flex items-center gap-1.5">
            <ModelPicker ref="pickerRef" />
            <button
              data-test="composer-send"
              type="button"
              class="btn-primary grid h-[26px] w-[26px] place-items-center rounded-md"
              :disabled="!(text.trim() || hasFiles) || !ready"
              title="Send (Enter)"
              aria-label="Send"
              @click="send"
            >
              <Send class="h-[13px] w-[13px]" />
            </button>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

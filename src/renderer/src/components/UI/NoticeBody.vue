<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { X } from 'lucide-vue-next'
import BaseModal from './BaseModal.vue'
import { useNoticeStore, type Notice } from '../../stores/noticeStore'

// The row inside a NoticeBar or a NoticeLine entry: message, action, dismiss
const props = defineProps<{ notice: Notice }>()
const store = useNoticeStore()

const colour: Record<Notice['kind'], string> = {
  success: 'var(--success-color)',
  info: 'var(--info-color)',
  warning: 'var(--warning-color)',
  error: 'var(--error-color)'
}

function urgent(kind: Notice['kind']): boolean {
  return kind === 'warning' || kind === 'error'
}

// Details: when the line cuts the message off, it has several lines, or the notice carries a
// breakdown. The dialog holds the notice open (no timeout) until it closes.
const text = ref<HTMLElement | null>(null)
const cut = ref(false)
function measure(): void {
  const el = text.value
  cut.value = !!el && el.scrollWidth > el.clientWidth
}
const hasDetails = computed(
  () => cut.value || props.notice.message.includes('\n') || !!props.notice.detail
)
const fullText = computed(() =>
  props.notice.detail ? `${props.notice.message}\n\n${props.notice.detail}` : props.notice.message
)
const open = ref(false)
function openDetails(): void {
  open.value = true
  store.pause(props.notice.id)
}
function closeDetails(): void {
  open.value = false
  store.resume(props.notice.id)
}
function pauseIfIdle(): void {
  store.pause(props.notice.id)
}
function resumeIfIdle(): void {
  if (!open.value) store.resume(props.notice.id)
}
let observer: ResizeObserver | null = null
onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && text.value) {
    observer = new ResizeObserver(measure)
    observer.observe(text.value)
  }
})
watch(
  () => props.notice.message,
  () => nextTick(measure)
)
onBeforeUnmount(() => observer?.disconnect())

function copy(): void {
  void navigator.clipboard?.writeText(fullText.value)
}

// The notice closes after its action, even a failing one; if the action posted this notice again
// (same id, a new message), the new one stays
async function act(): Promise<void> {
  const shown = props.notice
  try {
    await shown.action?.run()
  } catch {
    // the action reports its own failure
  } finally {
    const now = store.notices.find((n) => n.id === shown.id)
    // notify() puts a new object in the list, so the same object means nothing replaced it
    if (now && toRaw(now) === toRaw(shown)) store.dismiss(shown.id)
  }
}
</script>

<template>
  <div
    :role="urgent(notice.kind) ? 'alert' : 'status'"
    :aria-live="urgent(notice.kind) ? 'assertive' : 'polite'"
    class="flex min-w-0 flex-1 items-center gap-2.5 self-stretch pl-2.5 pr-1.5 text-xs theme-text-primary"
    :style="{ boxShadow: `inset 2px 0 0 ${colour[notice.kind]}` }"
    @mouseenter="pauseIfIdle"
    @mouseleave="resumeIfIdle"
    @focusin="pauseIfIdle"
    @focusout="resumeIfIdle"
  >
    <span ref="text" class="min-w-0 flex-1 truncate" :title="notice.message">{{
      notice.message
    }}</span>
    <button
      v-if="hasDetails"
      data-test="notice-details"
      type="button"
      class="flex-none px-1.5 py-0.5 text-[11px] font-medium theme-text-secondary hover:theme-text-primary hover:underline"
      @click="openDetails"
    >
      Details
    </button>
    <button
      v-if="notice.action"
      data-test="action"
      type="button"
      class="flex-none px-1.5 py-0.5 text-[11px] font-medium theme-accent hover:underline"
      @click="act"
    >
      {{ notice.action.label }}
    </button>
    <button
      type="button"
      aria-label="Dismiss"
      class="flex h-5 w-5 flex-none items-center justify-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
      @click="store.dismiss(notice.id)"
    >
      <X class="h-3 w-3" />
    </button>
    <BaseModal v-if="open" :open="open" title="Details" size="md" @close="closeDetails">
      <pre
        class="m-0 max-h-[60vh] overflow-auto whitespace-pre-wrap break-words px-5 py-4 font-mono text-xs leading-relaxed theme-text-primary"
        >{{ fullText }}</pre
      >
      <template #footer>
        <span class="flex-1"></span>
        <button
          data-test="notice-copy"
          type="button"
          class="h-7 rounded-[5px] border theme-border px-3 text-xs theme-text-primary hover:theme-bg-hover"
          @click="copy"
        >
          Copy
        </button>
        <button
          type="button"
          class="h-7 rounded-[5px] px-3 text-xs font-medium theme-accent-bg theme-accent-text"
          @click="closeDetails"
        >
          Close
        </button>
      </template>
    </BaseModal>
  </div>
</template>

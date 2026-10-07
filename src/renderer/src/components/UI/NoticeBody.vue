<script setup lang="ts">
import { toRaw } from 'vue'
import { X } from 'lucide-vue-next'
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
    @mouseenter="store.pause(notice.id)"
    @mouseleave="store.resume(notice.id)"
    @focusin="store.pause(notice.id)"
    @focusout="store.resume(notice.id)"
  >
    <span class="min-w-0 flex-1 truncate" :title="notice.message">{{ notice.message }}</span>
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
  </div>
</template>

<script setup lang="ts">
import { X } from 'lucide-vue-next'
import BaseModal from '../UI/BaseModal.vue'
import { useConversationsStore } from '../../stores/conversationsStore'
import { useAIStore } from '../../stores/aiStore'
import { useConfirm } from '../../composables/useConfirm'

// The active project's earlier threads: open one, delete one or all
defineProps<{ open: boolean; anchorEl: HTMLElement | null }>()
const emit = defineEmits<{ close: [] }>()

const store = useConversationsStore()
const aiStore = useAIStore()
const confirm = useConfirm()

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })
function when(iso: string): string {
  const minutes = Math.round((Date.parse(iso) - Date.now()) / 60_000)
  if (Math.abs(minutes) < 60) return relative.format(minutes, 'minute')
  const hours = Math.round(minutes / 60)
  if (Math.abs(hours) < 24) return relative.format(hours, 'hour')
  return relative.format(Math.round(hours / 24), 'day')
}

async function openOne(id: string): Promise<void> {
  emit('close')
  await store.open(id)
}
async function removeOne(id: string, title: string): Promise<void> {
  const ok = await confirm.ask({
    title: 'Delete conversation',
    message: `“${title}” is deleted from this Mac.`,
    confirmLabel: 'Delete',
    destructive: true
  })
  if (ok) await store.remove(id)
}
async function removeAll(): Promise<void> {
  const ok = await confirm.ask({
    title: 'Delete all conversations',
    message: 'Every saved conversation of this project is deleted from this Mac.',
    confirmLabel: 'Delete all',
    destructive: true
  })
  if (ok) await store.removeAll()
}
</script>

<template>
  <BaseModal :open="open" title="History" size="xs" :anchor-el="anchorEl" @close="emit('close')">
    <div class="p-1.5 text-xs">
      <p v-if="!store.list.length" data-test="conv-empty" class="px-2.5 py-2 theme-text-muted">
        No earlier conversations for this project
      </p>
      <div
        v-for="c in store.list"
        :key="c.id"
        class="group flex items-center rounded hover:theme-bg-hover"
      >
        <button
          data-test="conv-row"
          type="button"
          :aria-current="c.id === aiStore.conversationId ? 'true' : undefined"
          class="flex min-w-0 flex-1 flex-col items-start gap-0.5 px-2.5 py-1.5 text-left"
          :class="c.id === aiStore.conversationId ? 'theme-text-primary' : 'theme-text-secondary'"
          @click="openOne(c.id)"
        >
          <span class="w-full truncate">{{ c.title }}</span>
          <span class="text-[10px] theme-text-muted"
            >{{ when(c.updatedAt) }} · {{ c.messages }} message{{
              c.messages === 1 ? '' : 's'
            }}</span
          >
        </button>
        <button
          :data-test="`conv-delete-${c.id}`"
          type="button"
          class="mr-1 grid h-5 w-5 flex-none place-items-center rounded theme-text-muted opacity-0 hover:theme-text-primary group-hover:opacity-100 focus:opacity-100"
          :aria-label="`Delete ${c.title}`"
          @click.stop="removeOne(c.id, c.title)"
        >
          <X class="h-3 w-3" />
        </button>
      </div>
      <div class="mx-1 my-1.5 h-px theme-border-bg"></div>
      <button
        v-if="store.list.length"
        data-test="conv-delete-all"
        type="button"
        class="w-full rounded px-2.5 py-1.5 text-left text-error hover:theme-bg-hover"
        @click="removeAll"
      >
        Delete all for this project
      </button>
      <p
        data-test="conv-privacy"
        class="px-2.5 pb-1 pt-1 text-[10px] leading-snug theme-text-muted"
      >
        Threads are kept on this Mac and may contain data the assistant read from your databases.
      </p>
    </div>
  </BaseModal>
</template>

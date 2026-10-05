<script setup lang="ts">
import ConversationList from './ConversationList.vue'
import { useConversationsStore } from '../../stores/conversationsStore'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { X, Settings, SquarePen, History, ArrowUpFromLine } from 'lucide-vue-next'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDatabaseStore } from '../../stores/databaseStore'
import { useOverlays } from '../../composables/useOverlays'
import { useClaudeCodePermissionsModal } from '../../composables/useClaudeCodePermissionsModal'
import { shortModel } from '../../assistant/answer'
import ClaudeCodePermissionsModal from '../Onboarding/ClaudeCodePermissionsModal.vue'
import NoticeBar from '../UI/NoticeBar.vue'
import Thread from './Thread.vue'
import StatusLine from './StatusLine.vue'
import Composer from './Composer.vue'
import EnvironmentBadge from '../UI/EnvironmentBadge.vue'

// The assistant column: the chrome header, the thread, the status line, the composer
const props = defineProps<{ show: boolean; docked?: boolean }>()
const emit = defineEmits<{ close: [] }>()

const ai = useAI()
const aiStore = useAIStore()
const settingsStore = useSettingsStore()
const databaseStore = useDatabaseStore()
const overlays = useOverlays()
const { show: showPermissionsModal, close: closePermissionsModal } = useClaudeCodePermissionsModal()

const rootRef = ref<HTMLElement | null>(null)
const threadRef = ref<InstanceType<typeof Thread> | null>(null)
const composerRef = ref<InstanceType<typeof Composer> | null>(null)

const PROVIDER_LABELS: Record<string, string> = {
  'claude-code': 'Claude Code',
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  ollama: 'Ollama'
}
const providerLabel = computed(() => PROVIDER_LABELS[settingsStore.settings.ai.provider] ?? '')
const modelLabel = computed(() => shortModel(settingsStore.settings.ai.model))

// ⌘↵ and ⎋ act on the first pending card — before the composer sees them; never under a modal,
// never from a held key, and only while the keys come from this column (or from nowhere in
// particular): in the editor ⌘↵ is Run and ⎋ has its own meanings, and a card is consent
function onCardKey(e: KeyboardEvent): void {
  if (aiStore.toolRequests.length === 0 || overlays.top.value) return
  if (e.repeat || e.isComposing || e.defaultPrevented) return
  const active = document.activeElement
  const inColumn = !active || active === document.body || !!rootRef.value?.contains(active)
  if (!inColumn) return
  // The slash menu takes Escape itself
  if (e.key === 'Escape' && rootRef.value?.querySelector('[role="listbox"]')) return
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    // a write changes data: its ⌘↵ needs focus in the column, not just nowhere in particular
    if (aiStore.toolRequests[0]?.kind === 'write' && !rootRef.value?.contains(active)) return
    e.preventDefault()
    e.stopPropagation()
    threadRef.value?.primaryCard()
  } else if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    threadRef.value?.denyCard()
  }
}
let listening = false
watch(
  () => aiStore.toolRequests.length > 0,
  (pending) => {
    if (pending && !listening) {
      window.addEventListener('keydown', onCardKey, true)
      listening = true
    } else if (!pending && listening) {
      window.removeEventListener('keydown', onCardKey, true)
      listening = false
    }
  },
  { immediate: true }
)
onUnmounted(() => {
  if (listening) window.removeEventListener('keydown', onCardKey, true)
})

// Ask from a panel or ⌘J: the composer takes focus — also when the request came before the
// column existed (it opens and mounts on the same bump)
watch(
  () => aiStore.focusRequest,
  async (request) => {
    if (request === aiStore.focusConsumed) return
    // only the panel in the assistant's current home takes it (the other one may be leaving)
    if (!!props.docked !== (databaseStore.assistantDock === 'drawer')) return
    aiStore.consumeFocus()
    await nextTick()
    composerRef.value?.focus()
  },
  { immediate: true }
)

function openSettings(): void {
  settingsStore.openModal('ai')
}
function undock(): void {
  databaseStore.setAssistantDock('code')
  aiStore.requestFocus()
}

defineExpose({ focus: () => composerRef.value?.focus() })

// The project's earlier threads, anchored to the header button
const historyButton = ref<HTMLElement | null>(null)
const historyOpen = ref(false)
const conversations = useConversationsStore()
function openHistory(): void {
  historyOpen.value = true
  void conversations.refresh()
}
</script>

<template>
  <div
    v-if="show"
    ref="rootRef"
    class="flex h-full flex-col border-l theme-border theme-bg-secondary"
  >
    <!-- Header: the mosaic's chrome -->
    <header
      class="flex h-[var(--panel-header)] flex-none items-center gap-2 border-b theme-border px-3 theme-bg-secondary"
    >
      <span class="flex-none text-[10px] font-medium uppercase tracking-[.1em] theme-text-secondary"
        >Assistant</span
      >
      <span class="min-w-0 truncate font-mono text-[11px] theme-text-muted">
        {{ providerLabel }} · {{ modelLabel }}
      </span>
      <EnvironmentBadge />
      <span
        v-if="docked"
        data-test="scope-badge"
        class="flex-none font-mono text-[11px] theme-accent"
        >database</span
      >
      <span class="ml-auto flex flex-none items-center gap-1">
        <button
          v-if="docked"
          data-test="undock-assistant"
          class="flex h-5 items-center gap-1 rounded px-1.5 text-[11px] theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Dock beside the code"
          @click="undock"
        >
          <ArrowUpFromLine class="h-3 w-3" /> beside code
        </button>
        <button
          ref="historyButton"
          data-test="conv-history"
          class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Conversations"
          aria-label="Conversations"
          @click="openHistory"
        >
          <History class="h-3 w-3" />
        </button>
        <button
          v-if="aiStore.hasMessages"
          class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="New conversation (this one stays in History)"
          aria-label="New conversation"
          @click="ai.newConversation()"
        >
          <SquarePen class="h-3 w-3" />
        </button>
        <button
          class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="AI Settings"
          aria-label="AI Settings"
          @click="openSettings"
        >
          <Settings class="h-3 w-3" />
        </button>
        <button
          class="grid h-5 w-5 place-items-center rounded theme-text-muted hover:theme-bg-hover hover:theme-text-primary"
          title="Close"
          aria-label="Close the assistant"
          @click="emit('close')"
        >
          <X class="h-3 w-3" />
        </button>
      </span>
    </header>
    <NoticeBar scope="assistant" />

    <Thread ref="threadRef" @open-model-picker="composerRef?.openModelPicker()" />

    <StatusLine />
    <Composer ref="composerRef" />
    <ConversationList
      v-if="historyOpen"
      :open="historyOpen"
      :anchor-el="historyButton"
      @close="historyOpen = false"
    />
  </div>

  <ClaudeCodePermissionsModal :show="showPermissionsModal" @close="closePermissionsModal" />
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { Sparkles, AlertCircle, Settings } from 'lucide-vue-next'
import type { AIMessage } from '@shared/types'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { notify } from '../../stores/noticeStore'
import { pickSmallerModel } from '../../assistant/models'
import { scopeFor, type Reference } from '../../assistant/references'
import UserMessage from './UserMessage.vue'
import AnswerMessage from './AnswerMessage.vue'
import ToolGroup from './ToolGroup.vue'
import ToolCard from './ToolCard.vue'
import MigrationCard from './MigrationCard.vue'
import AIErrorCard from './AIErrorCard.vue'
import ApplyFileModal from './ApplyFileModal.vue'

// The conversation: user bubbles, answers with their tool groups, the live turn, the first
// pending card, the error card — and what each of them can do
const emit = defineEmits<{ openModelPicker: [] }>()

const ai = useAI()
const aiStore = useAIStore()
const sessionStore = useSessionStore()
const projectStore = useProjectStore()
const fileStore = useFileStore()
const mosaic = useMosaicStore()
const settingsStore = useSettingsStore()

const busy = computed(() => aiStore.isWaiting || aiStore.isStreaming)
const session = computed(() => sessionStore.activeSession)
const ledgerRunId = computed(() => session.value?.result?.runId ?? null)
const projectRoot = computed(() => projectStore.activeProject?.path ?? '')
// Any project-relative path may be a chip; the click checks the file is there
const scope = computed(() =>
  scopeFor(session.value?.result ?? null, session.value?.code ?? '', () => true)
)

const lastId = computed(() => aiStore.lastMessage?.id ?? null)
const streamingMessage = computed<AIMessage | null>(() =>
  aiStore.isStreaming && aiStore.streamingMessageId
    ? {
        id: aiStore.streamingMessageId,
        role: 'assistant',
        content: aiStore.streamingContent,
        timestamp: ''
      }
    : null
)
const firstCard = computed(() => aiStore.toolRequests[0] ?? null)

function groupOpen(id: string, fallback: boolean): boolean {
  return aiStore.toolGroupOpen[id] ?? fallback
}
function toggleGroup(id: string, fallback: boolean): void {
  aiStore.setToolGroupOpen(id, !groupOpen(id, fallback))
}

// The first card: Allow / Run or Deny — also what ⌘↵ and ⎋ do from the panel
function primaryCard(): void {
  const card = firstCard.value
  if (!card) return
  if (card.kind === 'migration') return void ai.migrationPrimary(card.id)
  if (card.kind === 'write') {
    if (!card.write?.error) void ai.answerWrite(card.id, 'commit')
  } else if (card.kind === 'run') void ai.approveRun(card.id)
  else ai.answerPermission(card.id, { behavior: 'allow' })
}
function denyCard(): void {
  const card = firstCard.value
  if (card?.kind === 'migration') return void ai.answerMigration(card.id, 'deny')
  if (card) ai.denyRequest(card.id)
}
defineExpose({ primaryCard, denyCard })

// A migration card's buttons: answer its pending call, or act on the written file later
type MigrationAction =
  | 'preview'
  | 'writeAndMigrate'
  | 'write'
  | 'openInEditor'
  | 'deny'
  | 'migrate'
  | 'rollback'
function onMigration(id: string, action: MigrationAction): void {
  const card = aiStore.migrations[id]
  if (!card) return
  if (action === 'preview') void ai.previewMigration(id)
  else if (action === 'migrate') void ai.migrateCard(id)
  else if (action === 'rollback') void ai.rollbackCard(id)
  else if (card.state !== 'pending') {
    if (action === 'openInEditor') ai.openMigration(id)
  } else void ai.answerMigration(id, action)
}

// Apply to file: the diff first, the write on Write — and only inside the project, whatever the
// model wrote after `php:`
const applying = ref<{ file: string; content: string } | null>(null)
function apply(file: string, content: string): void {
  if (file.includes('..') || file.startsWith('/') || !projectRoot.value) {
    notify({ kind: 'warning', scope: 'assistant', message: `${file} is outside the project` })
    return
  }
  applying.value = { file, content }
}
async function writeApplied(): Promise<void> {
  const pending = applying.value
  applying.value = null
  if (pending) await ai.applyToFile(pending.file, pending.content)
}

// A reference in an answer, against the ledger's run
async function follow(ref: Reference): Promise<void> {
  const result = session.value?.result ?? null
  if (ref.kind === 'block') return mosaic.follow({ kind: 'block', index: ref.n })
  if (ref.kind === 'line') return mosaic.follow({ kind: 'line', line: ref.n })
  if (ref.kind === 'query') {
    const q = result?.sqlQueries[ref.n - 1]
    if (q)
      mosaic.follow({ kind: 'queries', line: q.origin?.line ?? 0, block: q.origin?.block ?? null })
    return
  }
  if (ref.kind === 'request') {
    const r = result?.httpRequests[ref.n - 1]
    if (r)
      mosaic.follow({ kind: 'requests', line: r.origin?.line ?? 0, block: r.origin?.block ?? null })
    return
  }
  if (ref.kind !== 'file') return
  // Inside the project only, whatever produced the reference
  if (ref.path.includes('..') || ref.path.startsWith('/') || !projectRoot.value) return
  const path = `${projectRoot.value}/${ref.path}`
  const read = await window.electronAPI.readFile(path)
  if (!read.editable) {
    notify({ kind: 'warning', scope: 'assistant', message: `${ref.path} is not in the project` })
    return
  }
  await fileStore.openFile(path)
}

// A rate limit's "smaller model": the first listed model that looks like one, else the picker
async function switchToSmallerModel(): Promise<void> {
  const settings = settingsStore.settings.ai
  let smaller: string | null = null
  try {
    const result = await window.electronAPI.aiGetModels(settings.provider)
    smaller = pickSmallerModel(result.models, settings.model)
  } catch {
    smaller = null
  }
  if (!smaller) return emit('openModelPicker')
  await settingsStore.updateSettings({ ai: { ...settings, model: smaller } })
  await ai.retry()
}

function openSettings(): void {
  settingsStore.openModal('ai')
}

// Keep the newest thing in view
const scroller = ref<HTMLElement | null>(null)
watch(
  [
    () => aiStore.messages.length,
    () => aiStore.streamingContent,
    () => aiStore.isWaiting,
    () => aiStore.toolRequests.length,
    () => aiStore.error
  ],
  async () => {
    await nextTick()
    if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight
  }
)
</script>

<template>
  <div ref="scroller" class="min-h-0 flex-1 overflow-auto p-3">
    <!-- Not enabled / not configured / nothing yet -->
    <div
      v-if="!ai.isEnabled.value"
      class="flex h-full flex-col items-center justify-center px-4 text-center"
    >
      <Sparkles class="mb-3 h-10 w-10 opacity-50 theme-text-muted" />
      <p class="mb-1 text-sm theme-text-primary">AI Assistant is disabled</p>
      <p class="mb-4 text-xs theme-text-muted">Enable AI in settings to get started</p>
      <button
        class="flex items-center gap-2 rounded px-3 py-1.5 text-sm theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="openSettings"
      >
        <Settings class="h-4 w-4" /> Open Settings
      </button>
    </div>
    <div
      v-else-if="!ai.isConfigured.value"
      class="flex h-full flex-col items-center justify-center px-4 text-center"
    >
      <AlertCircle class="mb-3 h-10 w-10 text-warning opacity-70" />
      <p class="mb-1 text-sm theme-text-primary">API key required</p>
      <p class="mb-4 text-xs theme-text-muted">Add your API key in settings to use AI</p>
      <button
        class="flex items-center gap-2 rounded px-3 py-1.5 text-sm theme-accent-bg"
        :style="{ color: 'var(--accent-text)' }"
        @click="openSettings"
      >
        <Settings class="h-4 w-4" /> Configure API Key
      </button>
    </div>
    <div
      v-else-if="!aiStore.hasMessages && !busy"
      class="flex h-full flex-col items-center justify-center px-4 text-center"
    >
      <Sparkles class="mb-3 h-10 w-10 opacity-50 theme-text-muted" />
      <p class="mb-1 text-sm theme-text-primary">How can I help?</p>
      <p class="text-xs theme-text-muted">Ask about this run, or type / for an action</p>
    </div>

    <div v-else data-test="thread" class="flex flex-col gap-3">
      <template v-for="message in aiStore.messages" :key="message.id">
        <template v-if="message.role === 'user'">
          <UserMessage :message="message" />
          <MigrationCard
            v-for="m in aiStore.migrationsFor(message.id)"
            :key="m.id"
            :card="m"
            @action="(a) => onMigration(m.id, a)"
          />
        </template>
        <template v-else-if="message.role === 'assistant'">
          <AnswerMessage
            :message="message"
            :streaming="false"
            :can-retry="!busy && message.id === lastId"
            :runs="aiStore.runsByMessage[message.id] ?? []"
            :ledger-run-id="ledgerRunId"
            :scope="scope"
            :busy="session?.isExecuting ?? false"
            @insert="ai.insertCode"
            @replace="ai.replaceCode"
            @run="(code, id) => void ai.runCode(code, id)"
            @apply="apply"
            @retry="void ai.retryAnswer(message.id)"
            @reference="follow"
          />
          <ToolGroup
            v-if="aiStore.getToolActivityForMessage(message.id).length"
            :rows="aiStore.getToolActivityForMessage(message.id)"
            :open="groupOpen(message.id, false)"
            :live="false"
            :runs="aiStore.runsByMessage[message.id] ?? []"
            :ledger-run-id="ledgerRunId"
            @toggle="toggleGroup(message.id, false)"
          />
          <MigrationCard
            v-for="m in aiStore.migrationsFor(message.id)"
            :key="m.id"
            :card="m"
            @action="(a) => onMigration(m.id, a)"
          />
        </template>
      </template>

      <!-- The turn in progress: dots before the first chunk, then the live group and the answer -->
      <div
        v-if="aiStore.isWaiting && !aiStore.isStreaming"
        data-test="thinking"
        class="flex min-h-9 items-center gap-1.5 rounded-lg border theme-border px-3 py-1.5 theme-bg-primary"
        aria-label="Thinking"
      >
        <span v-if="aiStore.streamingActivity.length === 0" class="ai-dot"></span>
        <span
          v-if="aiStore.streamingActivity.length === 0"
          class="ai-dot"
          style="animation-delay: 150ms"
        ></span>
        <span
          v-if="aiStore.streamingActivity.length === 0"
          class="ai-dot"
          style="animation-delay: 300ms"
        ></span>
        <ToolGroup
          v-if="aiStore.streamingActivity.length"
          class="min-w-0 flex-1"
          :rows="aiStore.streamingActivity"
          :open="groupOpen('live', true)"
          :live="true"
          :runs="aiStore.turnRuns"
          :ledger-run-id="ledgerRunId"
          @toggle="toggleGroup('live', true)"
        />
      </div>
      <template v-if="streamingMessage">
        <ToolGroup
          v-if="aiStore.streamingActivity.length"
          :rows="aiStore.streamingActivity"
          :open="groupOpen(streamingMessage.id, true)"
          :live="true"
          :runs="aiStore.turnRuns"
          :ledger-run-id="ledgerRunId"
          @toggle="toggleGroup(streamingMessage!.id, true)"
        />
        <AnswerMessage
          :message="streamingMessage"
          :streaming="true"
          :can-retry="false"
          :runs="aiStore.turnRuns"
          :ledger-run-id="ledgerRunId"
          :scope="scope"
          :busy="true"
        />
      </template>

      <!-- This turn's migration cards: the pending one answers with its own buttons -->
      <MigrationCard
        v-for="m in aiStore.migrationsInTurn"
        :key="m.id"
        :card="m"
        @action="(a) => onMigration(m.id, a)"
      />

      <!-- The first tool waiting for the user; the rest queue behind it -->
      <ToolCard
        v-if="firstCard && firstCard.kind !== 'migration'"
        :key="firstCard.id"
        :request="firstCard"
        :queued="aiStore.toolRequests.length - 1"
        @run="primaryCard"
        @allow="(always) => ai.answerPermission(firstCard!.id, { behavior: 'allow', always })"
        @deny="denyCard"
        @edit-first="void ai.editFirst(firstCard!.id)"
        @commit="void ai.answerWrite(firstCard!.id, 'commit')"
        @stage="void ai.answerWrite(firstCard!.id, 'stage')"
      />

      <ApplyFileModal
        v-if="applying"
        :file="applying.file"
        :root="projectRoot"
        :content="applying.content"
        @close="applying = null"
        @write="writeApplied"
      />

      <AIErrorCard
        v-if="aiStore.error && aiStore.error.kind !== 'cancelled'"
        :error="aiStore.error"
        :can-retry="!busy"
        :login-command="ai.loginCommand.value"
        @retry="ai.retry"
        @switch-model="switchToSmallerModel"
        @open-settings="openSettings"
        @login="ai.openClaudeLogin"
      />
    </div>
  </div>
</template>

<style>
/* Pulsing dots while nothing has come back yet */
.ai-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
  opacity: 0.35;
  animation: ai-dot-pulse 1.2s ease-in-out infinite;
}
@keyframes ai-dot-pulse {
  0%,
  80%,
  100% {
    opacity: 0.25;
    transform: translateY(0);
  }
  40% {
    opacity: 1;
    transform: translateY(-2px);
  }
}
</style>

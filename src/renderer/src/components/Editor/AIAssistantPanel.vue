<script setup lang="ts">
import { ref } from 'vue'
import { X, Send, Search, Play, ChevronRight, Loader2 } from 'lucide-vue-next'
import { getFileIconPath } from '../../utils/fileIcons'

defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const inputMessage = ref('')
const isProcessing = ref(true) // Demo state

// Demo data for the mockup
const attachedFiles = ref([{ name: 'User.php', path: '/app/Models/User.php' }])

const messages = ref([
  {
    type: 'user',
    content: 'how many users do we have?'
  }
])

const currentStatus = ref('Waiting for approval...')

const toolCalls = ref([
  {
    type: 'search',
    icon: 'search',
    label: 'Searched',
    description: 'How do we count the number of users?',
    completed: true
  },
  {
    type: 'tool',
    icon: 'code',
    label: 'Calling evaluate-local-php-code',
    description: '',
    completed: false,
    pending: true
  }
])

function handleSend() {
  if (!inputMessage.value.trim()) return
  // Would send message here
  inputMessage.value = ''
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    handleSend()
  }
}
</script>

<template>
  <div v-if="show" class="h-full flex flex-col theme-bg-secondary border-l theme-border">
    <!-- Header -->
    <div
      class="flex items-center justify-between px-3 py-1.5 border-b theme-border theme-bg-primary"
    >
      <span class="text-xs font-medium theme-text-muted uppercase tracking-wider"
        >AI Assistant</span
      >
      <button
        class="p-1 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
        @click="emit('close')"
      >
        <X class="w-4 h-4" />
      </button>
    </div>

    <!-- Content -->
    <div class="flex-1 overflow-auto p-3 space-y-3">
      <!-- User Message -->
      <div class="space-y-2">
        <div class="flex items-start gap-2 p-3 rounded-lg theme-bg-primary border theme-border">
          <div class="flex-1 space-y-2">
            <!-- Attached Files -->
            <div v-if="attachedFiles.length > 0" class="flex flex-wrap gap-1.5">
              <div
                v-for="file in attachedFiles"
                :key="file.path"
                class="inline-flex items-center gap-1.5 px-2 py-1 rounded theme-bg-tertiary text-xs"
              >
                <img :src="getFileIconPath(file.name)" class="w-3.5 h-3.5" alt="" />
                <span class="theme-text-secondary">{{ file.name }}</span>
              </div>
            </div>

            <!-- Message Content -->
            <p class="text-sm theme-text-primary">{{ messages[0]?.content }}</p>
          </div>
        </div>

        <!-- Status -->
        <div class="flex items-center justify-between px-1">
          <div class="flex items-center gap-2">
            <Loader2 v-if="isProcessing" class="w-3.5 h-3.5 theme-text-muted animate-spin" />
            <span class="text-xs theme-text-muted">{{ currentStatus }}</span>
          </div>
          <button
            v-if="isProcessing"
            class="flex items-center gap-1 px-2 py-1 text-xs theme-text-muted hover:theme-text-primary transition-colors"
          >
            Stop
            <kbd class="px-1 py-0.5 rounded theme-bg-tertiary text-[10px]">⌘⇧⌫</kbd>
          </button>
        </div>
      </div>

      <!-- Tool Calls -->
      <div class="space-y-2">
        <div
          v-for="(tool, index) in toolCalls"
          :key="index"
          class="rounded-lg border theme-border overflow-hidden"
        >
          <!-- Completed tool call -->
          <div v-if="tool.completed" class="flex items-center gap-2 px-3 py-2 theme-bg-primary">
            <Search class="w-3.5 h-3.5 theme-text-muted" />
            <span class="text-xs theme-text-muted">{{ tool.label }}</span>
            <span class="text-xs theme-text-secondary">{{ tool.description }}</span>
          </div>

          <!-- Pending tool call -->
          <div v-else-if="tool.pending" class="theme-bg-primary">
            <div class="flex items-center gap-2 px-3 py-2">
              <ChevronRight class="w-3.5 h-3.5 theme-text-muted" />
              <span class="text-xs theme-text-primary">{{ tool.label }}</span>
            </div>
            <div
              class="flex items-center justify-end gap-2 px-3 py-2 border-t theme-border theme-bg-secondary"
            >
              <button
                class="flex items-center gap-1 px-2 py-1 text-xs theme-text-muted hover:theme-text-primary transition-colors"
              >
                Cancel
                <kbd class="px-1 py-0.5 rounded theme-bg-tertiary text-[10px]">⇧⎋</kbd>
              </button>
              <button
                class="flex items-center gap-1.5 px-3 py-1.5 text-xs rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors"
              >
                <Play class="w-3 h-3" />
                Run tool
                <kbd class="px-1 py-0.5 rounded bg-emerald-700 text-[10px]">⇧⏎</kbd>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Input Area -->
    <div class="border-t theme-border p-3 theme-bg-primary">
      <div class="flex items-stretch gap-2 p-1.5 rounded-lg theme-bg-tertiary border theme-border">
        <input
          v-model="inputMessage"
          type="text"
          placeholder="Ask about your code..."
          class="flex-1 bg-transparent text-sm theme-text-primary placeholder:theme-text-muted focus:outline-none px-2 py-1"
          @keydown="handleKeydown"
        />
        <button
          class="flex-shrink-0 px-3 rounded theme-accent-bg transition-colors hover:brightness-110 flex items-center justify-center"
          style="color: var(--accent-text)"
          @click="handleSend"
        >
          <Send class="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>
</template>

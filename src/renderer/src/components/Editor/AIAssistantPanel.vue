<script setup lang="ts">
import { ref, nextTick, watch, computed } from 'vue'
import {
  X,
  Send,
  Loader2,
  AlertCircle,
  Copy,
  FileCode,
  Settings,
  Trash2,
  Sparkles,
  Check,
  XCircle,
  Terminal,
  FileSearch,
  FolderOpen,
  Search,
  Globe,
  ChevronDown,
  ChevronRight
} from 'lucide-vue-next'
import { useAI } from '../../composables/useAI'
import { useAIStore } from '../../stores/aiStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import ToolRequestCard from './ToolRequestCard.vue'
import AIErrorCard from './AIErrorCard.vue'
import { useClaudeCodePermissionsModal } from '../../composables/useClaudeCodePermissionsModal'
import ClaudeCodePermissionsModal from '../Onboarding/ClaudeCodePermissionsModal.vue'
import { getFileIconPath } from '../../utils/fileIcons'
import { sanitizeHtml } from '../../utils/safeHtml'
import { Marked } from 'marked'
import { markedHighlight } from 'marked-highlight'
import hljs from 'highlight.js/lib/core'
import php from 'highlight.js/lib/languages/php'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import sql from 'highlight.js/lib/languages/sql'
import json from 'highlight.js/lib/languages/json'
import bash from 'highlight.js/lib/languages/bash'
import xml from 'highlight.js/lib/languages/xml'
import NoticeBar from '../UI/NoticeBar.vue'

// Register languages
hljs.registerLanguage('php', php)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('json', json)
hljs.registerLanguage('bash', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('xml', xml)

// Configure marked with highlight.js
const marked = new Marked(
  markedHighlight({
    langPrefix: 'hljs language-',
    highlight(code: string, lang: string) {
      if (lang && hljs.getLanguage(lang)) {
        try {
          return hljs.highlight(code, { language: lang }).value
        } catch {
          // Fall through to auto-detection
        }
      }
      try {
        return hljs.highlightAuto(code).value
      } catch {
        return code
      }
    }
  })
)

defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const settingsStore = useSettingsStore()
const aiStore = useAIStore()
const projectStore = useProjectStore()
const {
  show: showPermissionsModal,
  close: closePermissionsModal
} = useClaudeCodePermissionsModal()

const {
  messages,
  isWaiting,
  isStreaming,
  streamingContent,
  error,
  hasMessages,
  isEnabled,
  isConfigured,
  toolRequests,
  loginCommand,
  sendMessage,
  cancelStream,
  applyToEditor,
  applyToFile,
  approveRun,
  answerPermission,
  denyRequest,
  retry,
  openClaudeLogin,
  newConversation
} = useAI()

const inputMessage = ref('')
const inputRef = ref<HTMLTextAreaElement | null>(null)
const messagesContainer = ref<HTMLElement | null>(null)

function resizeInput() {
  const el = inputRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.overflowY = 'hidden'
  if (!inputMessage.value) return
  const next = el.scrollHeight
  const max = parseFloat(getComputedStyle(el).maxHeight) || Infinity
  if (next > max) {
    el.style.height = `${max}px`
    el.style.overflowY = 'auto'
  } else {
    el.style.height = `${next}px`
  }
}

watch(inputMessage, () => {
  nextTick(resizeInput)
})
const copiedCode = ref<string | null>(null)
const appliedFile = ref<string | null>(null)
const applyingFile = ref<string | null>(null)
const expandedToolActivity = ref<Set<string>>(new Set())

// Get tool activity for a message
function getToolActivity(messageId: string) {
  return aiStore.getToolActivityForMessage(messageId)
}

// Toggle tool activity expansion
function toggleToolActivity(messageId: string) {
  if (expandedToolActivity.value.has(messageId)) {
    expandedToolActivity.value.delete(messageId)
  } else {
    expandedToolActivity.value.add(messageId)
  }
}

// Get icon for tool name (ours and Claude Code's)
function getToolIcon(toolName: string) {
  switch (toolName) {
    case 'read_file':
    case 'Read':
      return FileSearch
    case 'list_directory':
      return FolderOpen
    case 'find_file':
    case 'Glob':
    case 'Grep':
      return Search
    case 'execute_tinker':
    case 'Bash':
      return Terminal
    case 'WebFetch':
    case 'WebSearch':
      return Globe
    default:
      return FileCode
  }
}

// A file path as the project sees it
function relativeToProject(path: string): string {
  const root = projectStore.activeProject?.path
  return root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
}

// Format tool arguments for display
function formatToolArgs(toolName: string, args?: Record<string, unknown>): string {
  if (!args) return ''
  const str = (key: string): string => (typeof args[key] === 'string' ? (args[key] as string) : '')
  switch (toolName) {
    case 'read_file':
    case 'list_directory':
      return str('path')
    case 'find_file':
      return str('filename')
    case 'execute_tinker':
      return str('code').slice(0, 50) + (str('code').length > 50 ? '...' : '')
    case 'Bash':
      return str('command').slice(0, 60)
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit':
      return relativeToProject(str('file_path') || str('notebook_path'))
    case 'Glob':
    case 'Grep':
      return str('pattern')
    case 'WebFetch':
      return str('url')
    case 'WebSearch':
      return str('query')
    default:
      return JSON.stringify(args).slice(0, 50)
  }
}

// Scroll to bottom when new messages, cards or errors arrive
watch(
  [messages, streamingContent, isWaiting, toolRequests, error],
  async () => {
    await nextTick()
    if (messagesContainer.value) {
      messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
    }
  },
  { deep: true }
)

function handleSend() {
  if (!inputMessage.value.trim() || isStreaming.value || isWaiting.value) return
  sendMessage(inputMessage.value.trim())
  inputMessage.value = ''
  nextTick(resizeInput)
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    handleSend()
  }
}

function handleApplyToEditor(code: string) {
  applyToEditor(code)
}

async function handleApplyToFile(filePath: string, code: string) {
  applyingFile.value = filePath
  const result = await applyToFile(filePath, code)
  applyingFile.value = null

  if (result.success) {
    appliedFile.value = filePath
    setTimeout(() => {
      appliedFile.value = null
    }, 2000)
  } else {
    // Could show an error toast here
    console.error('Failed to apply to file:', result.error)
  }
}

function copyToClipboard(text: string) {
  navigator.clipboard.writeText(text)
  copiedCode.value = text
  setTimeout(() => {
    copiedCode.value = null
  }, 2000)
}

function openSettings() {
  settingsStore.openModal('ai')
}

// Extract code blocks with their positions for "Apply" buttons
interface CodeBlock {
  code: string
  language: string
  filePath?: string // Optional file path for "Apply to File" feature
}

function extractCodeBlocks(content: string): CodeBlock[] {
  // Match ```language:filepath or ```language
  const regex = /```(\w+)?(?::([^\n]+))?\n([\s\S]*?)```/g
  const blocks: CodeBlock[] = []
  let match
  while ((match = regex.exec(content)) !== null) {
    blocks.push({
      language: match[1] || 'plaintext',
      filePath: match[2]?.trim(),
      code: match[3].trim()
    })
  }
  return blocks
}

// Get just the filename from a path
function getFileName(filePath: string): string {
  return filePath.split('/').pop() || filePath
}

// Render markdown content
function renderMarkdown(content: string): string {
  return sanitizeHtml(marked.parse(content) as string)
}

// Remove code blocks from content to get text only
function getTextWithoutCodeBlocks(content: string): string {
  // Match ```language:filepath or ```language format
  return content.replace(/```(\w+)?(?::[^\n]+)?\n[\s\S]*?```/g, '').trim()
}

// Highlight code using highlight.js
function highlightCode(code: string, language: string): string {
  if (language && hljs.getLanguage(language)) {
    try {
      return hljs.highlight(code, { language }).value
    } catch {
      // Fall through
    }
  }
  try {
    return hljs.highlightAuto(code).value
  } catch {
    return code
  }
}

// Render streaming content with basic markdown support
const renderedStreamingContent = computed(() => {
  if (!streamingContent.value) return ''
  // For streaming, render as markdown too for better preview
  return renderMarkdown(streamingContent.value)
})

// Check if processing (waiting or streaming)
const isProcessing = computed(() => isWaiting.value || isStreaming.value)

// Current in-flight tool call (most recent one still 'calling')
const activeToolActivity = computed(() => {
  for (let i = aiStore.streamingActivity.length - 1; i >= 0; i--) {
    const a = aiStore.streamingActivity[i]
    if (a.status === 'calling') return a
  }
  return null
})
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
      <div class="flex items-center gap-1">
        <button
          v-if="hasMessages"
          class="p-1 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
          title="New conversation"
          @click="newConversation()"
        >
          <Trash2 class="w-3.5 h-3.5" />
        </button>
        <button
          class="p-1 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
          title="AI Settings"
          @click="openSettings"
        >
          <Settings class="w-3.5 h-3.5" />
        </button>
        <button
          class="p-1 rounded theme-text-muted hover:theme-text-primary hover:theme-bg-hover transition-colors"
          @click="emit('close')"
        >
          <X class="w-4 h-4" />
        </button>
      </div>
    </div>
    <NoticeBar scope="assistant" />

    <!-- Content -->
    <div ref="messagesContainer" class="flex-1 overflow-auto p-3 space-y-3">
      <!-- Not Enabled State -->
      <div
        v-if="!isEnabled"
        class="flex flex-col items-center justify-center h-full text-center px-4"
      >
        <Sparkles class="w-10 h-10 theme-text-muted mb-3 opacity-50" />
        <p class="text-sm theme-text-primary mb-1">AI Assistant is disabled</p>
        <p class="text-xs theme-text-muted mb-4">Enable AI in settings to get started</p>
        <button
          class="flex items-center gap-2 px-3 py-1.5 text-sm theme-accent-bg rounded transition-colors"
          style="color: var(--accent-text)"
          @click="openSettings"
        >
          <Settings class="w-4 h-4" />
          Open Settings
        </button>
      </div>

      <!-- Not Configured State -->
      <div
        v-else-if="!isConfigured"
        class="flex flex-col items-center justify-center h-full text-center px-4"
      >
        <AlertCircle class="w-10 h-10 text-amber-500 mb-3 opacity-70" />
        <p class="text-sm theme-text-primary mb-1">API key required</p>
        <p class="text-xs theme-text-muted mb-4">Add your API key in settings to use AI</p>
        <button
          class="flex items-center gap-2 px-3 py-1.5 text-sm theme-accent-bg rounded transition-colors"
          style="color: var(--accent-text)"
          @click="openSettings"
        >
          <Settings class="w-4 h-4" />
          Configure API Key
        </button>
      </div>

      <!-- Empty State -->
      <div
        v-else-if="!hasMessages && !isProcessing"
        class="flex flex-col items-center justify-center h-full text-center px-4"
      >
        <Sparkles class="w-10 h-10 theme-text-muted mb-3 opacity-50" />
        <p class="text-sm theme-text-primary mb-1">How can I help?</p>
        <p class="text-xs theme-text-muted">
          Ask about your code, debug issues, or get suggestions
        </p>
      </div>

      <!-- Messages -->
      <template v-else>
        <div v-for="message in messages" :key="message.id" class="space-y-2">
          <!-- User Message -->
          <div
            v-if="message.role === 'user'"
            class="flex items-start gap-2 p-3 rounded-lg theme-bg-primary border theme-border"
          >
            <div class="flex-1 space-y-2">
              <!-- Attachments -->
              <div v-if="message.attachments?.length" class="flex flex-wrap gap-1.5">
                <div
                  v-for="attachment in message.attachments"
                  :key="attachment.name"
                  class="inline-flex items-center gap-1.5 px-2 py-1 rounded theme-bg-tertiary text-xs"
                >
                  <img
                    v-if="attachment.type === 'file'"
                    :src="getFileIconPath(attachment.name)"
                    class="w-3.5 h-3.5"
                    alt=""
                  />
                  <span class="theme-text-secondary">{{ attachment.name }}</span>
                </div>
              </div>
              <p class="text-sm theme-text-primary whitespace-pre-wrap">{{ message.content }}</p>
            </div>
          </div>

          <!-- Assistant Message -->
          <div v-else-if="message.role === 'assistant'" class="space-y-2">
            <div
              v-if="message.content"
              class="ai-message-content p-3 rounded-lg theme-bg-tertiary text-sm theme-text-primary"
            >
              <!-- Text content without code blocks -->
              <div
                v-if="getTextWithoutCodeBlocks(message.content)"
                class="prose prose-sm prose-invert max-w-none mb-3"
                v-html="renderMarkdown(getTextWithoutCodeBlocks(message.content))"
              ></div>

              <!-- Code blocks with identifiers -->
              <div
                v-for="(block, idx) in extractCodeBlocks(message.content)"
                :key="idx"
                class="code-block-wrapper mb-3 last:mb-0"
              >
                <!-- Code block header with identifier -->
                <div
                  class="flex items-center justify-between px-3 py-1.5 rounded-t theme-bg-primary border border-b-0 theme-border"
                >
                  <div class="flex items-center gap-2 min-w-0 flex-1">
                    <span class="text-xs font-mono theme-accent-text font-medium"
                      >#{{ idx + 1 }}</span
                    >
                    <span class="text-xs theme-text-muted uppercase">{{ block.language }}</span>
                    <span
                      v-if="block.filePath"
                      :title="block.filePath"
                      class="text-xs theme-text-muted truncate min-w-0"
                      >→ {{ block.filePath }}</span
                    >
                  </div>
                  <div class="flex items-center gap-1 shrink-0">
                    <button
                      class="flex items-center gap-1 px-2 py-0.5 text-xs rounded theme-bg-hover hover:theme-bg-tertiary transition-colors"
                      :title="copiedCode === block.code ? 'Copied!' : 'Copy code'"
                      @click="copyToClipboard(block.code)"
                    >
                      <Check v-if="copiedCode === block.code" class="w-3 h-3 text-green-500" />
                      <Copy v-else class="w-3 h-3 theme-text-muted" />
                      <span class="theme-text-muted">{{
                        copiedCode === block.code ? 'Copied' : 'Copy'
                      }}</span>
                    </button>
                    <!-- Apply to File button (when file path is specified) -->
                    <button
                      v-if="block.filePath"
                      class="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                      :title="`Apply to ${block.filePath}`"
                      :disabled="applyingFile === block.filePath"
                      @click="handleApplyToFile(block.filePath!, block.code)"
                    >
                      <Loader2
                        v-if="applyingFile === block.filePath"
                        class="w-3 h-3 animate-spin"
                      />
                      <Check v-else-if="appliedFile === block.filePath" class="w-3 h-3" />
                      <FileCode v-else class="w-3 h-3" />
                      {{
                        appliedFile === block.filePath
                          ? 'Applied!'
                          : `Apply to ${getFileName(block.filePath)}`
                      }}
                    </button>
                    <!-- Apply to Editor button (for PHP code without file path) -->
                    <button
                      v-else-if="block.language === 'php'"
                      class="flex items-center gap-1 px-2 py-0.5 text-xs rounded bg-emerald-600 hover:bg-emerald-500 text-white transition-colors"
                      title="Apply to Tinker editor"
                      @click="handleApplyToEditor(block.code)"
                    >
                      <FileCode class="w-3 h-3" />
                      Apply to Editor
                    </button>
                  </div>
                </div>
                <!-- Code block content -->
                <pre
                  class="!mt-0 !rounded-t-none border border-t-0 theme-border"
                ><code :class="`hljs language-${block.language}`" v-html="highlightCode(block.code, block.language)"></code></pre>
              </div>
            </div>

            <!-- Tool Activity for this message -->
            <div v-if="getToolActivity(message.id).length > 0" class="mt-2">
              <button
                class="flex items-center gap-1 text-xs theme-text-muted hover:theme-text-secondary transition-colors"
                @click="toggleToolActivity(message.id)"
              >
                <component
                  :is="expandedToolActivity.has(message.id) ? ChevronDown : ChevronRight"
                  class="w-3 h-3"
                />
                <span
                  >{{ getToolActivity(message.id).length }} tool{{
                    getToolActivity(message.id).length > 1 ? 's' : ''
                  }}
                  used</span
                >
              </button>
              <div v-if="expandedToolActivity.has(message.id)" class="mt-1.5 pl-4 space-y-1">
                <div
                  v-for="(activity, actIdx) in getToolActivity(message.id)"
                  :key="actIdx"
                  class="flex items-center gap-2 text-xs"
                >
                  <component
                    :is="getToolIcon(activity.toolName)"
                    class="w-3 h-3 theme-text-muted"
                  />
                  <span class="theme-text-muted">{{ activity.toolName }}</span>
                  <span class="theme-text-secondary font-mono truncate max-w-[200px]">{{
                    formatToolArgs(activity.toolName, activity.input)
                  }}</span>
                  <span
                    v-if="activity.summary"
                    class="theme-text-muted truncate max-w-[160px]"
                    :title="activity.summary"
                    >{{ activity.summary }}</span
                  >
                  <Check v-if="activity.status === 'completed'" class="w-3 h-3 text-green-500" />
                  <XCircle v-else-if="activity.status === 'error'" class="w-3 h-3 text-red-400" />
                  <Loader2 v-else class="w-3 h-3 animate-spin theme-text-muted" />
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Active Tool Status Strip -->
        <div
          v-if="activeToolActivity && (isWaiting || isStreaming)"
          class="flex items-center gap-2 px-3 py-1.5 rounded-md theme-bg-primary border theme-border text-xs"
        >
          <component
            :is="getToolIcon(activeToolActivity.toolName)"
            class="w-3 h-3 theme-accent-text"
          />
          <span class="theme-text-muted">Running tool:</span>
          <span class="font-mono theme-text-primary">{{ activeToolActivity.toolName }}</span>
          <span class="theme-text-secondary font-mono truncate max-w-[180px]">{{
            formatToolArgs(activeToolActivity.toolName, activeToolActivity.input)
          }}</span>
          <span class="ml-auto ai-strip-pulse"></span>
        </div>

        <!-- Waiting State (before first chunk arrives) -->
        <div v-if="isWaiting && !isStreaming" class="space-y-2">
          <div class="p-3 rounded-lg theme-bg-tertiary text-sm theme-text-primary">
            <div class="flex items-center gap-1.5 h-4" aria-label="Thinking">
              <span class="ai-dot"></span>
              <span class="ai-dot" style="animation-delay: 150ms"></span>
              <span class="ai-dot" style="animation-delay: 300ms"></span>
            </div>
          </div>
        </div>

        <!-- Streaming Response -->
        <div v-if="isStreaming && streamingContent" class="space-y-2">
          <div
            class="ai-message-content p-3 rounded-lg theme-bg-tertiary text-sm theme-text-primary"
          >
            <div
              class="prose prose-sm prose-invert max-w-none"
              v-html="renderedStreamingContent"
            ></div>
          </div>
          <div class="flex items-center gap-1.5 pl-3 h-4" aria-label="Generating">
            <span class="ai-dot"></span>
            <span class="ai-dot" style="animation-delay: 150ms"></span>
            <span class="ai-dot" style="animation-delay: 300ms"></span>
          </div>
        </div>

        <!-- Tools waiting for the user: a run, or a Claude Code permission -->
        <ToolRequestCard
          v-for="request in toolRequests"
          :key="request.id"
          :request="request"
          :busy="false"
          @run="approveRun"
          @allow="(id, always) => answerPermission(id, { behavior: 'allow', always })"
          @deny="denyRequest"
        />

        <!-- What went wrong and what to do about it -->
        <AIErrorCard
          v-if="error && error.kind !== 'cancelled'"
          :error="error"
          :can-retry="!isProcessing"
          :login-command="loginCommand"
          @retry="retry"
          @open-settings="openSettings"
          @login="openClaudeLogin"
        />
      </template>
    </div>

    <!-- Status Bar -->
    <div
      v-if="isProcessing"
      class="flex items-center justify-between px-3 py-2 border-t theme-border theme-bg-tertiary"
    >
      <div class="flex items-center gap-2">
        <Loader2
          class="w-3.5 h-3.5 animate-spin"
          :class="isStreaming ? 'theme-accent-text' : 'theme-text-muted'"
        />
        <span
          class="text-xs"
          :class="isStreaming ? 'theme-accent-text' : 'theme-text-muted'"
        >{{ isWaiting && !isStreaming ? 'Sending...' : 'Generating...' }}</span>
      </div>
      <button
        class="flex items-center gap-1 px-2 py-1 text-xs theme-text-muted hover:theme-text-primary transition-colors"
        @click="cancelStream"
      >
        Stop
      </button>
    </div>

    <!-- Input Area -->
    <div class="border-t theme-border p-3 theme-bg-primary">
      <div class="flex items-end gap-2 p-1.5 rounded-lg theme-bg-tertiary border theme-border">
        <textarea
          ref="inputRef"
          v-model="inputMessage"
          rows="1"
          placeholder="Ask about your code..."
          :disabled="!isEnabled || !isConfigured || isProcessing"
          class="flex-1 bg-transparent border-0 text-sm leading-5 theme-text-primary placeholder:theme-text-muted focus:outline-none px-2 py-1.5 disabled:opacity-50 resize-none overflow-y-hidden max-h-[40vh] sm:max-h-48"
          @keydown="handleKeydown"
        />
        <button
          class="flex-shrink-0 h-8 w-8 rounded theme-accent-bg transition-colors hover:brightness-110 flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed"
          style="color: var(--accent-text)"
          :disabled="!inputMessage.trim() || !isEnabled || !isConfigured || isProcessing"
          @click="handleSend"
        >
          <Send class="w-4 h-4" />
        </button>
      </div>
    </div>
  </div>

  <ClaudeCodePermissionsModal
    :show="showPermissionsModal"
    @close="closePermissionsModal"
  />
</template>

<style>
/* Highlight.js theme - dark theme compatible */
.ai-message-content .hljs {
  background: transparent;
  color: #abb2bf;
}

.ai-message-content .hljs-comment,
.ai-message-content .hljs-quote {
  color: #5c6370;
  font-style: italic;
}

.ai-message-content .hljs-keyword,
.ai-message-content .hljs-selector-tag,
.ai-message-content .hljs-addition {
  color: #c678dd;
}

.ai-message-content .hljs-number,
.ai-message-content .hljs-string,
.ai-message-content .hljs-meta .hljs-meta-string,
.ai-message-content .hljs-literal,
.ai-message-content .hljs-doctag,
.ai-message-content .hljs-regexp {
  color: #98c379;
}

.ai-message-content .hljs-title,
.ai-message-content .hljs-section,
.ai-message-content .hljs-name,
.ai-message-content .hljs-selector-id,
.ai-message-content .hljs-selector-class {
  color: #e5c07b;
}

.ai-message-content .hljs-attribute,
.ai-message-content .hljs-attr,
.ai-message-content .hljs-variable,
.ai-message-content .hljs-template-variable,
.ai-message-content .hljs-class .hljs-title,
.ai-message-content .hljs-type {
  color: #e5c07b;
}

.ai-message-content .hljs-symbol,
.ai-message-content .hljs-bullet,
.ai-message-content .hljs-subst,
.ai-message-content .hljs-meta,
.ai-message-content .hljs-meta .hljs-keyword,
.ai-message-content .hljs-selector-attr,
.ai-message-content .hljs-selector-pseudo,
.ai-message-content .hljs-link {
  color: #61afef;
}

.ai-message-content .hljs-built_in,
.ai-message-content .hljs-deletion {
  color: #e06c75;
}

.ai-message-content .hljs-formula {
  background: #1e2029;
}

.ai-message-content .hljs-emphasis {
  font-style: italic;
}

.ai-message-content .hljs-strong {
  font-weight: bold;
}

/* Prose styling for markdown */
.ai-message-content .prose {
  color: inherit;
  line-height: 1.6;
}

.ai-message-content .prose p {
  margin: 0.5em 0;
}

.ai-message-content .prose p:first-child {
  margin-top: 0;
}

.ai-message-content .prose p:last-child {
  margin-bottom: 0;
}

.ai-message-content .prose code {
  background: var(--bg-primary, #1a1a2e);
  padding: 0.15em 0.4em;
  border-radius: 0.25rem;
  font-size: 0.875em;
  font-family: 'Menlo', 'Monaco', 'Courier New', monospace;
}

.ai-message-content .prose pre {
  background: var(--bg-primary, #1a1a2e);
  padding: 0.75rem 1rem;
  border-radius: 0.375rem;
  overflow-x: auto;
  margin: 0.75em 0;
}

.ai-message-content .prose pre code {
  background: transparent;
  padding: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
}

.ai-message-content .prose ul,
.ai-message-content .prose ol {
  margin: 0.5em 0;
  padding-left: 1.5em;
}

.ai-message-content .prose li {
  margin: 0.25em 0;
}

.ai-message-content .prose h1,
.ai-message-content .prose h2,
.ai-message-content .prose h3,
.ai-message-content .prose h4 {
  margin: 1em 0 0.5em;
  font-weight: 600;
  line-height: 1.3;
}

.ai-message-content .prose h1:first-child,
.ai-message-content .prose h2:first-child,
.ai-message-content .prose h3:first-child,
.ai-message-content .prose h4:first-child {
  margin-top: 0;
}

.ai-message-content .prose h1 {
  font-size: 1.25em;
}
.ai-message-content .prose h2 {
  font-size: 1.125em;
}
.ai-message-content .prose h3 {
  font-size: 1em;
}
.ai-message-content .prose h4 {
  font-size: 0.875em;
}

.ai-message-content .prose blockquote {
  border-left: 3px solid var(--border-color, #3a3a5a);
  padding-left: 1em;
  margin: 0.75em 0;
  color: var(--text-muted, #8888a8);
}

.ai-message-content .prose a {
  color: var(--accent-color, #6366f1);
  text-decoration: underline;
}

.ai-message-content .prose a:hover {
  opacity: 0.8;
}

.ai-message-content .prose hr {
  border: none;
  border-top: 1px solid var(--border-color, #3a3a5a);
  margin: 1em 0;
}

.ai-message-content .prose table {
  width: 100%;
  border-collapse: collapse;
  margin: 0.75em 0;
  font-size: 0.875em;
}

.ai-message-content .prose th,
.ai-message-content .prose td {
  border: 1px solid var(--border-color, #3a3a5a);
  padding: 0.5em 0.75em;
  text-align: left;
}

.ai-message-content .prose th {
  background: var(--bg-primary, #1a1a2e);
  font-weight: 600;
}

/* Code block wrapper styling */
.code-block-wrapper pre {
  background: var(--bg-primary, #1a1a2e);
  padding: 0.75rem 1rem;
  margin: 0;
  overflow-x: auto;
  border-radius: 0 0 0.375rem 0.375rem;
}

.code-block-wrapper pre code {
  font-size: 0.8125rem;
  line-height: 1.5;
  font-family: 'Menlo', 'Monaco', 'Courier New', monospace;
}

/* Theme accent text */
.theme-accent-text {
  color: var(--accent-color, #6366f1);
}

/* Pulsing dots — waiting-for-first-chunk indicator */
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

/* Trailing pulse dot on the tool status strip */
.ai-strip-pulse {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
  opacity: 0.5;
  animation: ai-dot-pulse 1.2s ease-in-out infinite;
}
</style>

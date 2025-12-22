<script setup lang="ts">
import { ref, computed, watch, nextTick } from 'vue'
import { X, Send, Loader2, Sparkles, Copy, Check } from 'lucide-vue-next'
import { useDatabaseStore } from '../../stores/databaseStore'
import { format } from 'sql-formatter'
import { Marked } from 'marked'
import { markedHighlight } from 'marked-highlight'
import hljs from 'highlight.js/lib/core'
import sql from 'highlight.js/lib/languages/sql'
import type { ColumnInfo } from '@shared/types'

hljs.registerLanguage('sql', sql)

const marked = new Marked(
  markedHighlight({
    langPrefix: 'hljs language-',
    highlight(code: string, lang: string) {
      if (lang === 'sql' || !lang) {
        try {
          return hljs.highlight(code, { language: 'sql' }).value
        } catch {
          return code
        }
      }
      return code
    }
  })
)

const props = defineProps<{
  show: boolean
}>()

const emit = defineEmits<{
  close: []
  apply: [sql: string]
}>()

const databaseStore = useDatabaseStore()

// Chat state
const messages = ref<Array<{ role: 'user' | 'assistant'; content: string }>>([])
const inputMessage = ref('')
const isLoading = ref(false)
const isLoadingSchema = ref(false)
const error = ref<string | null>(null)
const messagesContainer = ref<HTMLElement | null>(null)
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const copiedIndex = ref<string | null>(null)

// Full schema with all table columns
const fullSchema = ref<Map<string, ColumnInfo[]>>(new Map())

// Load columns for all tables
async function loadFullSchema() {
  if (!databaseStore.projectPath || databaseStore.tables.length === 0) return

  isLoadingSchema.value = true
  const schema = new Map<string, ColumnInfo[]>()

  try {
    // Fetch columns for each table
    for (const table of databaseStore.tables) {
      try {
        const columns = await window.electronAPI.databaseGetColumns(
          databaseStore.projectPath,
          table.name
        )
        schema.set(table.name, columns)
      } catch (err) {
        console.error(`Failed to load columns for ${table.name}:`, err)
        schema.set(table.name, [])
      }
    }
    fullSchema.value = schema
  } finally {
    isLoadingSchema.value = false
  }
}

// Build database schema context with ALL columns
const schemaContext = computed(() => {
  const tables = databaseStore.tables
  const connectionInfo = databaseStore.connectionInfo

  let schema = `Database: ${connectionInfo?.database || 'unknown'} (${connectionInfo?.driver || 'unknown'})\n\n`

  if (fullSchema.value.size === 0) {
    // Fallback to basic table list
    schema += `Tables: ${tables.map((t) => t.name).join(', ')}\n`
    return schema
  }

  schema += `Schema:\n`

  for (const table of tables) {
    const columns = fullSchema.value.get(table.name) || []
    schema += `\n${table.name}:\n`

    if (columns.length > 0) {
      for (const col of columns) {
        const nullable = col.nullable ? 'NULL' : 'NOT NULL'
        const primary = col.isPrimary ? ' PK' : ''
        schema += `  - ${col.name} (${col.type}, ${nullable}${primary})\n`
      }
    } else {
      schema += `  (columns not loaded)\n`
    }
  }

  return schema
})

// System prompt for SQL generation
const systemPrompt = computed(() => {
  return `You are a SQL query assistant. Help the user write SQL queries based on the database schema provided.

DATABASE SCHEMA:
${schemaContext.value}

RULES:
- Only generate SQL queries compatible with ${databaseStore.connectionInfo?.driver || 'MySQL'}
- When providing SQL, wrap it in a code block with \`\`\`sql
- Be concise but helpful
- If the user's request is unclear, ask for clarification
- Always explain what the query does briefly`
})

async function sendMessage() {
  if (!inputMessage.value.trim() || isLoading.value) return

  const userMessage = inputMessage.value.trim()
  inputMessage.value = ''
  error.value = null

  messages.value.push({ role: 'user', content: userMessage })
  await scrollToBottom()

  isLoading.value = true

  try {
    // Build messages for API
    const apiMessages = [
      { role: 'system' as const, content: systemPrompt.value },
      ...messages.value.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content }))
    ]

    const response = await window.electronAPI.aiChat(apiMessages)

    if (response.error) {
      error.value = response.error
    } else if (response.content) {
      messages.value.push({ role: 'assistant', content: response.content })
      await scrollToBottom()
    }
  } catch (err) {
    error.value = err instanceof Error ? err.message : 'Failed to get response'
  } finally {
    isLoading.value = false
  }
}

async function scrollToBottom() {
  await nextTick()
  if (messagesContainer.value) {
    messagesContainer.value.scrollTop = messagesContainer.value.scrollHeight
  }
}

function extractAllSqlFromMessage(content: string): string[] {
  const sqlBlocks: string[] = []

  // Extract all SQL code blocks
  const sqlMatches = content.matchAll(/```sql\n([\s\S]*?)```/g)
  for (const match of sqlMatches) {
    sqlBlocks.push(match[1].trim())
  }

  // If no SQL blocks found, try generic code blocks
  if (sqlBlocks.length === 0) {
    const codeMatches = content.matchAll(/```\n?([\s\S]*?)```/g)
    for (const match of codeMatches) {
      sqlBlocks.push(match[1].trim())
    }
  }

  return sqlBlocks
}

function applyQuery(sql: string) {
  try {
    const formatted = format(sql, {
      language: 'mysql',
      tabWidth: 2,
      keywordCase: 'upper'
    })
    emit('apply', formatted)
  } catch {
    emit('apply', sql)
  }
  emit('close')
}

function copyToClipboard(sql: string, messageIndex: number, blockIndex: number) {
  navigator.clipboard.writeText(sql)
  copiedIndex.value = `${messageIndex}-${blockIndex}`
  setTimeout(() => {
    copiedIndex.value = null
  }, 2000)
}

function renderMarkdown(content: string): string {
  return marked.parse(content) as string
}

function clearChat() {
  messages.value = []
  error.value = null
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    sendMessage()
  }
}

function autoResizeTextarea() {
  if (textareaRef.value) {
    textareaRef.value.style.height = 'auto'
    const newHeight = Math.min(textareaRef.value.scrollHeight, 120)
    textareaRef.value.style.height = newHeight + 'px'
  }
}

watch(inputMessage, () => {
  nextTick(autoResizeTextarea)
})

// Reset and load schema on open
watch(
  () => props.show,
  async (show) => {
    if (show) {
      messages.value = []
      inputMessage.value = ''
      error.value = null
      // Load full schema for all tables
      await loadFullSchema()
    }
  }
)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="show"
        class="fixed inset-0 z-50 flex items-center justify-center p-4"
        @click.self="emit('close')"
      >
        <!-- Backdrop -->
        <div class="absolute inset-0 bg-black/60" />

        <!-- Modal -->
        <div
          class="relative w-full max-w-2xl max-h-[80vh] flex flex-col theme-bg-primary rounded-xl shadow-2xl border theme-border overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-center justify-between px-4 py-3 border-b theme-border">
            <div class="flex items-center gap-2">
              <Sparkles class="w-5 h-5 text-purple-400" />
              <h2 class="text-sm font-semibold theme-text-primary">AI SQL Assistant</h2>
            </div>
            <div class="flex items-center gap-2">
              <button
                v-if="messages.length > 0"
                @click="clearChat"
                class="px-2 py-1 text-xs rounded theme-text-secondary hover:theme-bg-hover"
              >
                Clear
              </button>
              <button
                @click="emit('close')"
                class="p-1 rounded theme-text-secondary hover:theme-bg-hover"
              >
                <X class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Schema Info -->
          <div
            class="px-4 py-2 text-xs theme-text-muted border-b theme-border bg-purple-500/5 flex items-center gap-2"
          >
            <span class="font-medium">Context:</span>
            <span v-if="isLoadingSchema" class="flex items-center gap-1">
              <Loader2 class="w-3 h-3 animate-spin" />
              Loading schema...
            </span>
            <span v-else>
              {{ databaseStore.tables.length }} tables
              <span v-if="fullSchema.size > 0">
                ({{
                  Array.from(fullSchema.values()).reduce((sum, cols) => sum + cols.length, 0)
                }}
                columns)
              </span>
            </span>
          </div>

          <!-- Messages -->
          <div
            ref="messagesContainer"
            class="flex-1 overflow-y-auto p-4 min-h-[300px] flex flex-col"
          >
            <!-- Empty state -->
            <div
              v-if="messages.length === 0"
              class="flex-1 flex flex-col items-center justify-center text-center"
            >
              <Sparkles class="w-10 h-10 text-purple-400/50 mb-3" />
              <p class="text-sm theme-text-secondary mb-1">Ask me to help write SQL queries</p>
              <p class="text-xs theme-text-muted">
                I have access to your database schema (not data)
              </p>
            </div>

            <!-- Message list -->
            <div v-if="messages.length > 0" class="space-y-4">
              <div
                v-for="(message, index) in messages"
                :key="index"
                :class="['flex', message.role === 'user' ? 'justify-end' : 'justify-start']"
              >
                <div
                  :class="[
                    'max-w-[85%] rounded-lg px-3 py-2 text-sm',
                    message.role === 'user'
                      ? 'bg-purple-600 text-white'
                      : 'theme-bg-secondary theme-text-primary'
                  ]"
                >
                  <div
                    v-if="message.role === 'assistant'"
                    class="prose prose-sm prose-invert max-w-none ai-message-content"
                    v-html="renderMarkdown(message.content)"
                  />
                  <div v-else>{{ message.content }}</div>

                  <!-- Action buttons for each SQL block in assistant messages -->
                  <div
                    v-for="(sql, blockIndex) in extractAllSqlFromMessage(message.content)"
                    :key="blockIndex"
                    class="flex items-center gap-2 mt-2 pt-2 border-t border-white/10"
                  >
                    <span
                      v-if="extractAllSqlFromMessage(message.content).length > 1"
                      class="text-[10px] theme-text-muted"
                    >
                      Query {{ blockIndex + 1 }}:
                    </span>
                    <button
                      @click="applyQuery(sql)"
                      class="flex items-center gap-1 px-2 py-1 text-xs rounded bg-purple-600 hover:bg-purple-500 text-white transition-colors"
                    >
                      <Sparkles class="w-3 h-3" />
                      Use Query
                    </button>
                    <button
                      @click="copyToClipboard(sql, index, blockIndex)"
                      class="flex items-center gap-1 px-2 py-1 text-xs rounded theme-bg-tertiary hover:theme-bg-hover theme-text-secondary transition-colors"
                    >
                      <Check
                        v-if="copiedIndex === `${index}-${blockIndex}`"
                        class="w-3 h-3 text-green-400"
                      />
                      <Copy v-else class="w-3 h-3" />
                      {{ copiedIndex === `${index}-${blockIndex}` ? 'Copied' : 'Copy' }}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <!-- Loading indicator -->
            <div v-if="isLoading" class="flex justify-start">
              <div class="theme-bg-secondary rounded-lg px-3 py-2">
                <Loader2 class="w-4 h-4 animate-spin theme-text-muted" />
              </div>
            </div>
          </div>

          <!-- Error -->
          <div
            v-if="error"
            class="px-4 py-2 text-xs text-red-400 bg-red-900/20 border-t theme-border"
          >
            {{ error }}
          </div>

          <!-- Input -->
          <div class="p-3 border-t theme-border">
            <div class="flex gap-2 items-end">
              <textarea
                ref="textareaRef"
                v-model="inputMessage"
                @keydown="handleKeydown"
                placeholder="Describe the query you need..."
                class="flex-1 px-3 py-2 text-sm theme-bg-secondary theme-text-primary rounded-lg border theme-border resize-none focus:outline-none focus:ring-1 focus:ring-purple-500/50"
                rows="1"
                style="min-height: 38px"
                :disabled="isLoading"
              />
              <button
                @click="sendMessage"
                :disabled="!inputMessage.trim() || isLoading"
                class="px-3 rounded-lg bg-purple-600 hover:bg-purple-500 text-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center"
                style="min-height: 38px; min-width: 38px"
              >
                <Send class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.2s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}

.modal-enter-active .relative,
.modal-leave-active .relative {
  transition: transform 0.2s ease;
}

.modal-enter-from .relative,
.modal-leave-to .relative {
  transform: scale(0.95);
}

:deep(.ai-message-content) {
  line-height: 1.5;
}

:deep(.ai-message-content p) {
  margin-bottom: 0.5rem;
}

:deep(.ai-message-content p:last-child) {
  margin-bottom: 0;
}

:deep(.ai-message-content pre) {
  margin: 0.5rem 0;
  padding: 0.75rem;
  border-radius: 0.5rem;
  background: rgba(0, 0, 0, 0.3);
  overflow-x: auto;
}

:deep(.ai-message-content code) {
  font-family: 'Menlo', 'Monaco', monospace;
  font-size: 0.85em;
}

:deep(.ai-message-content pre code) {
  background: transparent;
  padding: 0;
}
</style>

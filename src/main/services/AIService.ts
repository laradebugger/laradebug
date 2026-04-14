import { EventEmitter } from 'events'
import { streamText, generateText, LanguageModel, CoreMessage, Tool } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
// Lazy-loaded: the Claude Agent SDK is ESM-only, so we must use dynamic import()
let _claudeCodeQuery: typeof import('@anthropic-ai/claude-agent-sdk').query | null = null
async function getClaudeCodeQuery() {
  if (!_claudeCodeQuery) {
    const mod = await import('@anthropic-ai/claude-agent-sdk')
    _claudeCodeQuery = mod.query
  }
  return _claudeCodeQuery
}
import { z } from 'zod'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { existsSync } from 'fs'
import { homedir } from 'os'

const execFileAsync = promisify(execFile)
import { readFile, readdir } from 'fs/promises'

/**
 * Resolve the claude binary path by checking known install locations.
 * Electron apps on macOS don't inherit the full shell PATH, so we
 * need to check common locations for both native and npm installs.
 */
let _resolvedClaudePath: string | null = null
function resolveClaudeBinary(): string | null {
  if (_resolvedClaudePath) return _resolvedClaudePath

  const home = homedir()
  const candidates = [
    // Native install (claude install / desktop app)
    join(home, '.local', 'bin', 'claude'),
    // npm global (default prefix)
    '/usr/local/bin/claude',
    // npm global (Homebrew Node on Apple Silicon)
    '/opt/homebrew/bin/claude',
    // npm global (Homebrew Node on Intel)
    '/usr/local/opt/node/bin/claude',
    // Cargo / other
    join(home, '.cargo', 'bin', 'claude')
  ]

  // Also check nvm versions if nvm is installed
  const nvmDir = join(home, '.nvm', 'versions', 'node')
  try {
    const nodeDirs = require('fs').readdirSync(nvmDir).reverse()
    for (const dir of nodeDirs) {
      candidates.push(join(nvmDir, dir, 'bin', 'claude'))
    }
  } catch {
    // nvm not installed
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      _resolvedClaudePath = candidate
      return candidate
    }
  }

  return null
}
import { join, relative } from 'path'
import { logger } from './LoggerService'
import { settingsService } from './SettingsService'
import type {
  AIMessage,
  AIStreamChunk,
  AIContext,
  AISettings,
  AIProvider,
  AIModelInfo,
  AIModelFetchResult
} from '../../shared/types'
import { AI_AUTOCOMPLETE_MODEL_DEFAULTS, AI_MODEL_OPTIONS } from '../../shared/types'

export interface AICompletionRequest {
  code: string
  cursorOffset: number
  language: string
  contextLines: number
  maxTokens: number
}

interface ActiveStream {
  abortController: AbortController
  conversationId: string
}

interface PendingToolCall {
  id: string
  toolName: string
  args: Record<string, unknown>
  resolve: (result: unknown) => void
  reject: (error: Error) => void
  conversationId: string
  timestamp: number
}

// Timeout for pending tool calls (5 minutes)
const TOOL_CALL_TIMEOUT_MS = 5 * 60 * 1000
// Cleanup interval (1 minute)
const TOOL_CALL_CLEANUP_INTERVAL_MS = 60 * 1000

// Model cache entry
interface CachedModel {
  model: LanguageModel
  apiKeyHash: string
}

// Model list cache entry
interface CachedModelList {
  models: AIModelInfo[]
  apiKeyHash: string
  fetchedAt: number
}

// Cache TTL for model lists (10 minutes)
const MODEL_LIST_CACHE_TTL_MS = 10 * 60 * 1000

// OpenAI chat model prefix allowlist
const OPENAI_CHAT_MODEL_PREFIXES = ['gpt-', 'chatgpt-', 'o1', 'o3', 'o4']
// OpenAI model exclusion patterns
const OPENAI_MODEL_EXCLUDES = ['realtime', 'audio', 'instruct', 'search']

export class AIService extends EventEmitter {
  private activeStreams: Map<string, ActiveStream> = new Map()
  private pendingToolCalls: Map<string, PendingToolCall> = new Map()
  private toolCallCleanupInterval: ReturnType<typeof setInterval> | null = null
  // Cache model instances to avoid recreating on every request
  private modelCache: Map<string, CachedModel> = new Map()
  // Cache fetched model lists per provider
  private modelListCache: Map<string, CachedModelList> = new Map()
  // Track Claude Code SDK session IDs for multi-turn conversations
  private claudeCodeSessions: Map<string, string> = new Map()

  constructor() {
    super()
    this.startToolCallCleanup()
  }

  /**
   * Simple hash function for API key to detect changes without storing the key
   */
  private hashApiKey(key: string): string {
    let hash = 0
    for (let i = 0; i < key.length; i++) {
      const char = key.charCodeAt(i)
      hash = (hash << 5) - hash + char
      hash = hash & hash // Convert to 32-bit integer
    }
    return hash.toString(16)
  }

  /**
   * Start periodic cleanup of stale pending tool calls
   */
  private startToolCallCleanup(): void {
    this.toolCallCleanupInterval = setInterval(() => {
      const now = Date.now()
      for (const [id, pending] of this.pendingToolCalls) {
        if (now - pending.timestamp > TOOL_CALL_TIMEOUT_MS) {
          pending.reject(new Error('Tool call timed out'))
          this.pendingToolCalls.delete(id)
          logger.warn(`Cleaned up stale tool call: ${id}`)
        }
      }
    }, TOOL_CALL_CLEANUP_INTERVAL_MS)
  }

  /**
   * Stop the cleanup interval (for testing or shutdown)
   */
  stopCleanup(): void {
    if (this.toolCallCleanupInterval) {
      clearInterval(this.toolCallCleanupInterval)
      this.toolCallCleanupInterval = null
    }
  }

  // Files/patterns the AI is not allowed to read
  private readonly fileBlacklist: string[] = [
    '.env',
    '.env.local',
    '.env.production',
    '.env.staging',
    '.env.testing',
    '.env.example',
    'auth.json',
    'credentials.json',
    '.git/config',
    'id_rsa',
    'id_ed25519',
    '.npmrc',
    '.pypirc'
  ]

  // Patterns to block (checked with includes)
  private readonly fileBlacklistPatterns: string[] = [
    'secret',
    'password',
    'credential',
    'private_key',
    '.pem',
    '.key'
  ]

  /**
   * Check if a file path is blacklisted
   */
  private isFileBlacklisted(filePath: string): boolean {
    const normalizedPath = filePath.toLowerCase()
    const fileName = normalizedPath.split('/').pop() || ''

    // Check exact matches
    if (this.fileBlacklist.some((blocked) => fileName === blocked.toLowerCase())) {
      return true
    }

    // Check patterns
    if (
      this.fileBlacklistPatterns.some((pattern) => normalizedPath.includes(pattern.toLowerCase()))
    ) {
      return true
    }

    return false
  }

  /**
   * Create tools for file operations
   */
  private createTools(projectPath?: string): Record<string, Tool> | undefined {
    if (!projectPath) return undefined

    const basePath = projectPath

    return {
      read_file: {
        description:
          'Read the contents of a file from the Laravel project. Use this to examine models, controllers, migrations, etc. Note: sensitive files like .env are blocked.',
        inputSchema: z.object({
          path: z
            .string()
            .describe(
              'Relative path from project root (e.g., "app/Models/User.php", "database/migrations/2024_01_01_create_users_table.php")'
            )
        }),
        execute: async ({ path: filePath }: { path: string }) => {
          try {
            // Security: check blacklist first
            if (this.isFileBlacklisted(filePath)) {
              return {
                error: 'Access denied: this file contains sensitive information and cannot be read'
              }
            }

            const fullPath = join(basePath, filePath)
            // Security: ensure path is within project
            const relativePath = relative(basePath, fullPath)
            if (relativePath.startsWith('..') || relativePath.startsWith('/')) {
              return { error: 'Access denied: path outside project directory' }
            }
            const content = await readFile(fullPath, 'utf-8')
            return { path: filePath, content: content.slice(0, 10000) }
          } catch (error) {
            return {
              error: `Failed to read file: ${error instanceof Error ? error.message : 'Unknown error'}`
            }
          }
        }
      },

      list_directory: {
        description: 'List files in a directory. Use this to explore the project structure.',
        inputSchema: z.object({
          path: z
            .string()
            .describe('Relative path from project root (e.g., "app/Models", "database/migrations")')
        }),
        execute: async ({ path: dirPath }: { path: string }) => {
          try {
            const fullPath = join(basePath, dirPath)
            const relativePath = relative(basePath, fullPath)
            if (relativePath.startsWith('..') || relativePath.startsWith('/')) {
              return { error: 'Access denied: path outside project directory' }
            }
            const entries = await readdir(fullPath, { withFileTypes: true })
            const files = entries.map((e) => ({
              name: e.name,
              type: e.isDirectory() ? 'directory' : 'file'
            }))
            return { path: dirPath, files }
          } catch (error) {
            return {
              error: `Failed to list directory: ${error instanceof Error ? error.message : 'Unknown error'}`
            }
          }
        }
      },

      find_file: {
        description: 'Search for files by name pattern in common Laravel directories.',
        inputSchema: z.object({
          filename: z
            .string()
            .describe('Filename or partial name to search for (e.g., "User", "CreateUsersTable")')
        }),
        execute: async ({ filename }: { filename: string }) => {
          const searchDirs = [
            'app/Models',
            'app/Http/Controllers',
            'database/migrations',
            'app/Services',
            'config',
            'routes'
          ]
          const results: string[] = []
          const searchLower = filename.toLowerCase()

          for (const dir of searchDirs) {
            try {
              const fullPath = join(basePath, dir)
              const entries = await readdir(fullPath, { withFileTypes: true })
              for (const entry of entries) {
                if (entry.isFile() && entry.name.toLowerCase().includes(searchLower)) {
                  results.push(`${dir}/${entry.name}`)
                }
              }
            } catch {
              // Directory doesn't exist, skip
            }
          }

          return { query: filename, matches: results.slice(0, 20) }
        }
      },

      execute_tinker: {
        description:
          'Execute PHP code in Laravel Tinker. Use this to test code, query the database, or verify implementations. REQUIRES USER APPROVAL before execution.',
        inputSchema: z.object({
          code: z.string().describe('PHP code to execute in Tinker (without <?php tags)')
        }),
        execute: async ({ code }: { code: string }, { toolCallId }: { toolCallId: string }) => {
          // This tool requires user approval - emit event and wait
          return new Promise((resolve, reject) => {
            const pendingCall: PendingToolCall = {
              id: toolCallId,
              toolName: 'execute_tinker',
              args: { code },
              resolve,
              reject,
              conversationId: '', // Will be set by the caller
              timestamp: Date.now()
            }
            this.pendingToolCalls.set(toolCallId, pendingCall)

            // Emit event to UI for approval
            this.emit('toolApprovalRequired', {
              id: toolCallId,
              toolName: 'execute_tinker',
              args: { code },
              description: 'Execute PHP code in Tinker'
            })
          })
        }
      }
    }
  }

  /**
   * Resolve a pending tool call with a result from the renderer
   * This is used when the renderer executes the code and sends back the result
   */
  resolveToolWithResult(toolCallId: string, result: { output: string; error?: string }): void {
    const pending = this.pendingToolCalls.get(toolCallId)
    if (!pending) {
      logger.warn(`No pending tool call found: ${toolCallId}`)
      return
    }

    this.pendingToolCalls.delete(toolCallId)
    pending.resolve(result)
  }

  /**
   * Reject a pending tool call
   */
  rejectTool(toolCallId: string): void {
    const pending = this.pendingToolCalls.get(toolCallId)
    if (!pending) {
      logger.warn(`No pending tool call found: ${toolCallId}`)
      return
    }

    this.pendingToolCalls.delete(toolCallId)
    pending.resolve({ error: 'User rejected the tool execution' })
  }

  /**
   * Get language model based on current settings (with caching)
   */
  private getModel(): LanguageModel {
    const settings = settingsService.get('ai') as AISettings
    const modelName = settings.model || this.getDefaultModel(settings.provider)
    const cacheKey = `${settings.provider}:${modelName}`

    // Get API key for this provider
    const apiKey = this.getApiKeyForProvider(settings)
    const apiKeyHash = this.hashApiKey(apiKey)

    // Check cache
    const cached = this.modelCache.get(cacheKey)
    if (cached && cached.apiKeyHash === apiKeyHash) {
      return cached.model
    }

    // Create new model
    const model = this.createModel(settings, modelName)

    // Cache it
    this.modelCache.set(cacheKey, { model, apiKeyHash })

    return model
  }

  // Default models per provider
  private static readonly DEFAULT_MODELS: Record<string, string> = {
    openai: 'gpt-4o',
    anthropic: 'claude-opus-4-5-20251101',
    google: 'gemini-2.0-flash',
    ollama: 'llama3.2'
  }

  private static readonly DEFAULT_OLLAMA_URL = 'http://localhost:11434'

  /**
   * Get the default model name for a provider
   */
  private getDefaultModel(provider: string): string {
    return AIService.DEFAULT_MODELS[provider] || AIService.DEFAULT_MODELS.openai
  }

  /**
   * Get API key for the current provider
   */
  private getApiKeyForProvider(settings: AISettings): string {
    const { provider } = settings

    if (provider === 'ollama') {
      return settings.ollamaBaseUrl || AIService.DEFAULT_OLLAMA_URL
    }

    // Claude Code uses CLI authentication, no API key needed
    if (provider === 'claude-code') {
      return 'claude-code'
    }

    const keyMap: Record<string, string | undefined> = {
      openai: settings.openaiApiKey,
      anthropic: settings.anthropicApiKey,
      google: settings.googleApiKey
    }

    const apiKey = keyMap[provider]
    if (!apiKey) {
      throw new Error(
        `${provider.charAt(0).toUpperCase() + provider.slice(1)} API key not configured`
      )
    }
    return apiKey
  }

  /**
   * Create a new model instance
   */
  private createModel(settings: AISettings, modelName: string): LanguageModel {
    const { provider } = settings

    switch (provider) {
      case 'openai':
        return createOpenAI({ apiKey: settings.openaiApiKey! })(modelName)
      case 'anthropic':
        return createAnthropic({ apiKey: settings.anthropicApiKey! })(modelName)
      case 'google':
        return createGoogleGenerativeAI({ apiKey: settings.googleApiKey! })(modelName)
      case 'ollama':
        // Use .chat() to force Chat Completions API instead of Responses API
        return createOpenAI({
          baseURL: `${settings.ollamaBaseUrl || AIService.DEFAULT_OLLAMA_URL}/v1`,
          apiKey: 'ollama'
        }).chat(modelName)
      default:
        throw new Error(`Unknown AI provider: ${provider}`)
    }
  }

  /**
   * Clear the model cache (useful when settings change)
   */
  clearModelCache(): void {
    this.modelCache.clear()
  }

  /**
   * Build system prompt with context
   */
  private buildSystemPrompt(context?: AIContext): string {
    const settings = settingsService.getAll()
    const basePrompt = settings.ai.basePrompt || ''

    let systemContent = `You are an expert Laravel development assistant integrated into Laradebug, a desktop application for running Laravel Tinker commands with enhanced debugging capabilities.

## Your Role
- Help developers write and debug PHP code for Laravel Tinker sessions
- Analyze errors, SQL queries, HTTP requests, and debug output
- Suggest code improvements and explain Laravel/Eloquent patterns
- Provide concise, actionable solutions

${basePrompt}

## Response Guidelines
1. **Code suggestions for Tinker**: Wrap PHP code in \`\`\`php code blocks. The user can click "Apply to Editor" to use it in Tinker.
2. **File modifications**: When suggesting changes to a project file, use the format \`\`\`php:path/to/file.php to specify the target file. For example:
   \`\`\`php:app/Models/User.php
   // The full updated file content
   \`\`\`
   This shows an "Apply to File" button that writes directly to that file.
3. **Be concise**: Developers want quick answers. Skip unnecessary preamble.
4. **Explain briefly**: When fixing errors, briefly explain what went wrong.
5. **Use Laravel conventions**: Follow PSR-12, use Eloquent patterns, facades appropriately.
6. **Consider context**: Use the provided context (code, output, queries, errors) to give relevant answers.

## Common Tasks
- Debugging errors from Tinker output
- Writing Eloquent queries (explain query builder vs raw SQL trade-offs)
- Testing model relationships
- Exploring data with collections
- Debugging N+1 queries (visible in SQL panel)
- Testing API endpoints and analyzing responses

## Available Tools
You have access to tools to interact with the Laravel project:
- **read_file**: Read a file's contents (models, controllers, migrations, etc.)
- **list_directory**: List files in a directory
- **find_file**: Search for files by name
- **execute_tinker**: Execute PHP code in Tinker (requires user approval)

When the user asks about specific files (like "update the User model"), use these tools to read the actual file first before providing suggestions. Always read the file to understand the current implementation.

When the user asks you to run or test code, use **execute_tinker** to run it and see the results. The user will be asked to approve execution before it runs.

`

    if (context) {
      systemContent += '\n## Current Context\n'

      if (context.projectPath) {
        systemContent += `**Project**: ${context.projectPath}\n\n`
      }

      if (context.code) {
        systemContent += `### Editor Code (what user is working on)\n\`\`\`php\n${context.code}\n\`\`\`\n\n`
      }

      if (context.output) {
        systemContent += `### Last Execution Output\n\`\`\`\n${context.output.slice(0, 2000)}${context.output.length > 2000 ? '\n...(truncated)' : ''}\n\`\`\`\n\n`
      }

      if (context.sqlQueries?.length) {
        const recentQueries = context.sqlQueries.slice(-10)
        systemContent += `### Recent SQL Queries (${context.sqlQueries.length} total, showing last ${recentQueries.length})\n`
        for (const q of recentQueries) {
          systemContent += `- \`${q.query.slice(0, 200)}${q.query.length > 200 ? '...' : ''}\` (${q.time}ms)\n`
        }
        systemContent += '\n'
      }

      if (context.httpRequests?.length) {
        const recentRequests = context.httpRequests.slice(-5)
        systemContent += `### Recent HTTP Requests (${context.httpRequests.length} total)\n`
        for (const r of recentRequests) {
          systemContent += `- ${r.method} ${r.url} → ${r.statusCode} (${r.duration || 'N/A'}ms)\n`
        }
        systemContent += '\n'
      }

      if (context.debuggerEvents?.length) {
        const recentEvents = context.debuggerEvents.slice(-5)
        systemContent += `### Debug Events (Ray/dump output)\n`
        for (const e of recentEvents) {
          const content = typeof e.content === 'string' ? e.content : JSON.stringify(e.content)
          systemContent += `- [${e.type}] ${content.slice(0, 150)}${content.length > 150 ? '...' : ''}\n`
        }
        systemContent += '\n'
      }

      if (context.logs?.length) {
        const recentLogs = context.logs.slice(-5)
        systemContent += `### Laravel Logs\n`
        for (const l of recentLogs) {
          systemContent += `- [${l.level.toUpperCase()}] ${l.message.slice(0, 150)}${l.message.length > 150 ? '...' : ''}\n`
        }
        systemContent += '\n'
      }

      if (context.openFiles?.length) {
        systemContent += `### Open Files\n`
        for (const f of context.openFiles.slice(0, 5)) {
          systemContent += `- ${f.name} (${f.language})\n`
        }
        systemContent += '\n'
      }
    }

    return systemContent
  }

  /**
   * Convert AIMessage[] to CoreMessage[] for Vercel AI SDK
   */
  private convertMessages(messages: AIMessage[], context?: AIContext): CoreMessage[] {
    const coreMessages: CoreMessage[] = []

    // Add system message with context
    coreMessages.push({
      role: 'system',
      content: this.buildSystemPrompt(context)
    })

    // Convert user messages (skip system messages, they're already handled)
    for (const msg of messages) {
      if (msg.role === 'system') continue

      if (msg.role === 'user') {
        coreMessages.push({ role: 'user', content: msg.content })
      } else if (msg.role === 'assistant') {
        coreMessages.push({ role: 'assistant', content: msg.content })
      }
    }

    return coreMessages
  }

  /**
   * Stream a message
   */
  async streamMessage(
    conversationId: string,
    messages: AIMessage[],
    context?: AIContext
  ): Promise<void> {
    const abortController = new AbortController()
    this.activeStreams.set(conversationId, { abortController, conversationId })

    const messageId = `msg_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`

    try {
      const settings = settingsService.get('ai') as AISettings

      // Claude Code uses its own SDK, not Vercel AI SDK
      if (settings.provider === 'claude-code') {
        await this.streamMessageClaudeCode(conversationId, messages, context, messageId)
        return
      }

      const model = this.getModel()
      const coreMessages = this.convertMessages(messages, context)
      // Skip tools for Ollama as many models don't support them
      const tools =
        settings.provider === 'ollama' ? undefined : this.createTools(context?.projectPath)

      // Build options - maxSteps is valid but types are overly strict
      const streamOptions = {
        model,
        messages: coreMessages,
        tools,
        maxSteps: tools ? 5 : 1, // Only allow multi-step if tools are available
        abortSignal: abortController.signal,
        onStepFinish: (step: {
          toolCalls?: Array<{ toolName: string; input: unknown }>
          toolResults?: Array<{ toolName: string; output: unknown }>
        }) => {
          // Log tool usage for debugging
          if (step.toolCalls && step.toolCalls.length > 0) {
            for (const toolCall of step.toolCalls) {
              logger.debug(`AI tool call: ${toolCall.toolName}`, toolCall.input)
            }
          }
          if (step.toolResults && step.toolResults.length > 0) {
            for (const toolResult of step.toolResults) {
              logger.debug(
                `AI tool result: ${toolResult.toolName}`,
                typeof toolResult.output === 'string'
                  ? toolResult.output.slice(0, 200)
                  : toolResult.output
              )
            }
          }
        }
      }

      const result = streamText(streamOptions as Parameters<typeof streamText>[0])

      // Use fullStream to see all events including tool calls
      for await (const part of result.fullStream) {
        if (part.type === 'text-delta') {
          const streamChunk: AIStreamChunk = {
            conversationId,
            messageId,
            delta: part.text,
            done: false
          }
          this.emit('streamChunk', streamChunk)
        } else if (part.type === 'tool-call') {
          // Notify renderer about tool call
          logger.debug(`Calling tool: ${part.toolName}`)
          this.emit('toolActivity', {
            conversationId,
            messageId,
            type: 'call',
            toolName: part.toolName,
            args: part.input as Record<string, unknown>
          })
        } else if (part.type === 'tool-result') {
          // Tool executed, notify renderer
          logger.debug(`Tool ${part.toolName} completed`)
          this.emit('toolActivity', {
            conversationId,
            messageId,
            type: 'result',
            toolName: part.toolName,
            result:
              typeof part.output === 'string'
                ? part.output.slice(0, 500)
                : JSON.stringify(part.output).slice(0, 500)
          })
        }
      }

      // Send done signal
      this.emit('streamChunk', {
        conversationId,
        messageId,
        delta: '',
        done: true
      } as AIStreamChunk)
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        logger.debug('AI stream cancelled')
      } else {
        logger.error('AI stream error:', error)
        this.emit('streamError', {
          conversationId,
          error: error instanceof Error ? error.message : 'Unknown error'
        })
      }
    } finally {
      this.activeStreams.delete(conversationId)
    }
  }

  /**
   * Check if Claude Code CLI is installed and authenticated
   */
  async checkClaudeCodeStatus(): Promise<{
    installed: boolean
    authenticated: boolean
    binaryPath?: string
  }> {
    const claudePath = resolveClaudeBinary()
    if (!claudePath) {
      return { installed: false, authenticated: false }
    }

    try {
      await execFileAsync(claudePath, ['--version'], { timeout: 5000 })
    } catch {
      return { installed: false, authenticated: false }
    }

    try {
      // "auth status" is a fast local check — no LLM call, no tokens
      const { stdout } = await execFileAsync(claudePath, ['auth', 'status'], { timeout: 5000 })
      const authenticated = !stdout.toLowerCase().includes('not logged in')
      return { installed: true, authenticated, binaryPath: claudePath }
    } catch {
      // If "auth status" isn't available, fall back to assuming authenticated
      // (the actual query will fail later with a clear error if not)
      return { installed: true, authenticated: true, binaryPath: claudePath }
    }
  }

  /**
   * Stream a message using the Claude Code Agent SDK
   */
  private async streamMessageClaudeCode(
    conversationId: string,
    messages: AIMessage[],
    context: AIContext | undefined,
    messageId: string
  ): Promise<void> {
    const settings = settingsService.get('ai') as AISettings
    const modelName = settings.model || 'sonnet'

    // Get the latest user message
    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')
    if (!lastUserMessage) return

    // Check for existing session for multi-turn
    const sessionId = this.claudeCodeSessions.get(conversationId)

    // Build prompt: on first message include conversation history for context
    let prompt: string
    if (sessionId) {
      prompt = lastUserMessage.content
    } else {
      // Include prior conversation for context on first SDK call
      const history = messages.filter((m) => m.role !== 'system')
      if (history.length > 1) {
        prompt = history
          .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
          .join('\n\n')
      } else {
        prompt = lastUserMessage.content
      }
    }

    try {
      const claudePath = resolveClaudeBinary()
      if (!claudePath) {
        throw new Error('Claude Code CLI not found. Please install it and try again.')
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const queryOptions: any = {
        systemPrompt: this.buildSystemPrompt(context),
        model: modelName,
        includePartialMessages: true,
        maxTurns: 10,
        pathToClaudeCodeExecutable: claudePath
      }

      if (sessionId) {
        queryOptions.resume = sessionId
      }

      const claudeCodeQuery = await getClaudeCodeQuery()
      const stream = claudeCodeQuery({
        prompt,
        options: queryOptions
      })

      for await (const message of stream) {
        // Check if stream was cancelled
        if (!this.activeStreams.has(conversationId)) break

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const msg = message as any

        // Capture session ID for multi-turn
        if (msg.type === 'system' && msg.subtype === 'init' && msg.session_id) {
          this.claudeCodeSessions.set(conversationId, msg.session_id)
        }

        // Handle partial streaming events (real-time text)
        if (msg.type === 'stream_event' && msg.event) {
          const event = msg.event
          if (
            event.type === 'content_block_delta' &&
            event.delta?.type === 'text_delta' &&
            event.delta.text
          ) {
            this.emit('streamChunk', {
              conversationId,
              messageId,
              delta: event.delta.text,
              done: false
            } as AIStreamChunk)
          }
        }
      }

      // Send done signal
      this.emit('streamChunk', {
        conversationId,
        messageId,
        delta: '',
        done: true
      } as AIStreamChunk)
    } catch (error) {
      logger.error('Claude Code stream error:', error)
      this.emit('streamError', {
        conversationId,
        error: error instanceof Error ? error.message : 'Unknown error'
      })
    } finally {
      this.activeStreams.delete(conversationId)
    }
  }

  /**
   * Cancel an active stream
   */
  cancelStream(conversationId: string): void {
    const stream = this.activeStreams.get(conversationId)
    if (stream) {
      stream.abortController.abort()
      this.activeStreams.delete(conversationId)
    }
  }

  /**
   * Clear all main-process state tied to a conversation: cancel any active
   * stream and drop the Claude Code SDK session so the next turn starts fresh.
   */
  clearConversation(conversationId: string): void {
    this.cancelStream(conversationId)
    const hadSession = this.claudeCodeSessions.delete(conversationId)
    logger.debug(
      `AI conversation cleared: ${conversationId}${hadSession ? ' (claude-code session dropped)' : ''}`
    )
  }

  /**
   * Test connection with current settings
   */
  async testConnection(): Promise<{ success: boolean; error?: string }> {
    try {
      const settings = settingsService.get('ai') as AISettings

      // Claude Code uses CLI authentication check
      if (settings.provider === 'claude-code') {
        const status = await this.checkClaudeCodeStatus()
        if (!status.installed) {
          return { success: false, error: 'Claude Code CLI is not installed' }
        }
        if (!status.authenticated) {
          return {
            success: false,
            error: 'Claude Code CLI is not authenticated. Run "claude" in your terminal to log in.'
          }
        }
        return { success: true }
      }

      const model = this.getModel()

      // Use generateText instead of streamText for clearer error handling
      await generateText({
        model,
        messages: [{ role: 'user', content: 'Say "ok".' }],
        maxTokens: 5
      })

      return { success: true }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connection failed'
      logger.error('AI test connection failed:', message)
      return {
        success: false,
        error: message
      }
    }
  }

  /**
   * Simple non-streaming chat for quick AI interactions (e.g., SQL generation)
   */
  async chat(
    messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  ): Promise<{ content?: string; error?: string }> {
    try {
      const settings = settingsService.get('ai') as AISettings

      // Claude Code path: use the Agent SDK for non-streaming chat
      if (settings.provider === 'claude-code') {
        const systemMessage = messages.find((m) => m.role === 'system')
        const userMessages = messages.filter((m) => m.role !== 'system')
        const prompt = userMessages.map((m) => m.content).join('\n\n')
        const modelName = settings.model || 'sonnet'

        let resultText = ''
        const claudePath = resolveClaudeBinary()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const queryOptions: any = {
          systemPrompt: systemMessage?.content,
          model: modelName,
          allowedTools: [],
          maxTurns: 1,
          ...(claudePath && { pathToClaudeCodeExecutable: claudePath })
        }

        const claudeCodeQueryFn = await getClaudeCodeQuery()
        for await (const message of claudeCodeQueryFn({ prompt, options: queryOptions })) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const msg = message as any
          if (msg.type === 'result' && msg.result) {
            resultText = msg.result
          }
        }

        return { content: resultText }
      }

      const model = this.getModel()

      // Debug: Log message info
      const systemMessage = messages.find((m) => m.role === 'system')
      logger.debug('AI chat request:', {
        messageCount: messages.length,
        systemMessageLength: systemMessage?.content.length || 0,
        hasSystemMessage: !!systemMessage,
        roles: messages.map((m) => m.role),
        provider: settings.provider
      })

      // For Ollama, merge system message into first user message
      // as some models don't handle system messages well via OpenAI-compatible API
      let processedMessages = messages.map((m) => ({
        role: m.role,
        content: m.content
      }))

      if (settings.provider === 'ollama' && systemMessage) {
        const nonSystemMessages = messages.filter((m) => m.role !== 'system')
        if (nonSystemMessages.length > 0 && nonSystemMessages[0].role === 'user') {
          // Prepend system context to first user message
          processedMessages = nonSystemMessages.map((m, index) => ({
            role: m.role as 'user' | 'assistant',
            content:
              index === 0
                ? `<context>\n${systemMessage.content}\n</context>\n\n${m.content}`
                : m.content
          }))
          logger.debug('Ollama: Merged system message into first user message')
        }
      }

      const result = await generateText({
        model,
        messages: processedMessages,
        maxOutputTokens: 2000
      })

      logger.debug('AI chat response:', {
        responseLength: result.text.length,
        usage: result.usage
      })

      return { content: result.text }
    } catch (error) {
      logger.error('AI chat error:', error)
      return {
        error: error instanceof Error ? error.message : 'Chat failed'
      }
    }
  }

  /**
   * Get language model for autocomplete (may use different model than chat)
   */
  private getModelForCompletion(modelName: string): LanguageModel {
    const settings = settingsService.get('ai') as AISettings

    switch (settings.provider) {
      case 'openai': {
        if (!settings.openaiApiKey) {
          throw new Error('OpenAI API key not configured')
        }
        const openai = createOpenAI({ apiKey: settings.openaiApiKey })
        return openai(modelName)
      }
      case 'anthropic': {
        if (!settings.anthropicApiKey) {
          throw new Error('Anthropic API key not configured')
        }
        const anthropic = createAnthropic({ apiKey: settings.anthropicApiKey })
        return anthropic(modelName)
      }
      case 'google': {
        if (!settings.googleApiKey) {
          throw new Error('Google API key not configured')
        }
        const google = createGoogleGenerativeAI({ apiKey: settings.googleApiKey })
        return google(modelName)
      }
      case 'ollama': {
        // Use .chat() to force Chat Completions API instead of Responses API
        const ollama = createOpenAI({
          baseURL: `${settings.ollamaBaseUrl || 'http://localhost:11434'}/v1`,
          apiKey: 'ollama'
        })
        return ollama.chat(modelName)
      }
      default:
        throw new Error(`Unknown AI provider: ${settings.provider}`)
    }
  }

  /**
   * Extract code context around cursor position
   */
  private extractContext(
    code: string,
    cursorOffset: number,
    contextLines: number
  ): { prefix: string; suffix: string } {
    const lines = code.split('\n')
    let currentOffset = 0
    let cursorLine = 0
    let cursorCol = 0

    // Find cursor position in lines
    for (let i = 0; i < lines.length; i++) {
      const lineLength = lines[i].length + 1 // +1 for newline
      if (currentOffset + lineLength > cursorOffset) {
        cursorLine = i
        cursorCol = cursorOffset - currentOffset
        break
      }
      currentOffset += lineLength
    }

    // Get lines before and after cursor
    const halfContext = Math.floor(contextLines / 2)
    const startLine = Math.max(0, cursorLine - halfContext)
    const endLine = Math.min(lines.length - 1, cursorLine + halfContext)

    // Build prefix (lines before cursor + partial current line)
    const prefixLines = lines.slice(startLine, cursorLine)
    const currentLinePrefix = lines[cursorLine]?.substring(0, cursorCol) || ''
    const prefix = [...prefixLines, currentLinePrefix].join('\n')

    // Build suffix (rest of current line + lines after cursor)
    const currentLineSuffix = lines[cursorLine]?.substring(cursorCol) || ''
    const suffixLines = lines.slice(cursorLine + 1, endLine + 1)
    const suffix = [currentLineSuffix, ...suffixLines].join('\n')

    return { prefix, suffix }
  }

  /**
   * Build FIM (Fill-in-Middle) prompt for code completion
   */
  private buildFIMPrompt(prefix: string, suffix: string, language: string): string {
    const settings = settingsService.getAll()

    // Use custom base prompt for PHP, empty for other languages
    const context =
      language === 'php' && settings.ai.basePrompt
        ? settings.ai.basePrompt +
          '\n\n- Keep completions concise - complete the current statement or block only\n'
        : ''

    return `${context}
Complete the following ${language} code. Only output the completion text, no explanation, no markdown code blocks, no backticks. Output exactly the code that should be inserted at the cursor position.

<code_before_cursor>
${prefix}
</code_before_cursor>

<code_after_cursor>
${suffix}
</code_after_cursor>

Complete the code at the cursor position:`
  }

  /**
   * Get AI code completion
   */
  async getCompletion(request: AICompletionRequest): Promise<{ text: string } | null> {
    const settings = settingsService.getAll()

    // Check if both AI and autocomplete are enabled
    if (!settings.ai.enabled || !settings.ai.autocomplete?.enabled) {
      return null
    }

    // Claude Code doesn't support autocomplete (too much latency)
    if (settings.ai.provider === 'claude-code') {
      return null
    }

    try {
      // Extract context around cursor
      const { prefix, suffix } = this.extractContext(
        request.code,
        request.cursorOffset,
        request.contextLines
      )

      // Determine which model to use
      const autocompleteModel = settings.ai.autocomplete.model
      // For Ollama, fall back to main model if no autocomplete model set (don't use hardcoded defaults)
      const model =
        autocompleteModel ||
        (settings.ai.provider === 'ollama'
          ? settings.ai.model
          : AI_AUTOCOMPLETE_MODEL_DEFAULTS[settings.ai.provider])

      // Build FIM prompt
      const prompt = this.buildFIMPrompt(prefix, suffix, request.language)

      logger.debug('AI completion request:', {
        language: request.language,
        model,
        prefixLength: prefix.length,
        suffixLength: suffix.length
      })

      // Non-streaming call for speed
      const result = await generateText({
        model: this.getModelForCompletion(model),
        prompt,
        maxOutputTokens: request.maxTokens,
        temperature: 0.1 // Low for predictable completions
        // Note: stopSequences removed as some providers (Anthropic) reject whitespace-only sequences
      })

      const completionText = result.text.trim()

      // Filter out empty or problematic completions
      if (!completionText || completionText.startsWith('```')) {
        return null
      }

      logger.debug('AI completion result:', { text: completionText.substring(0, 100) })

      return { text: completionText }
    } catch (error) {
      logger.error('AI completion error:', error)
      return null
    }
  }

  /**
   * Fetch available models for any provider, with caching
   */
  async getModelsForProvider(
    provider: AIProvider,
    forceRefresh = false
  ): Promise<AIModelFetchResult> {
    const settings = settingsService.get('ai') as AISettings

    // Check cache (unless force refresh)
    if (!forceRefresh) {
      const cached = this.modelListCache.get(provider)
      if (cached && Date.now() - cached.fetchedAt < MODEL_LIST_CACHE_TTL_MS) {
        // For keyed providers, also verify the API key hasn't changed
        const currentKeyHash = this.getProviderKeyHash(provider, settings)
        if (!currentKeyHash || cached.apiKeyHash === currentKeyHash) {
          return { available: true, models: cached.models, fromCache: true }
        }
      }
    }

    try {
      let models: AIModelInfo[]

      switch (provider) {
        case 'anthropic':
          models = await this.getAnthropicModels(settings)
          break
        case 'openai':
          models = await this.getOpenAIModels(settings)
          break
        case 'google':
          models = await this.getGoogleModels(settings)
          break
        case 'ollama': {
          const result = await this.getOllamaModels()
          if (!result.available) {
            return { available: false, models: [], error: result.error }
          }
          models = result.models.map((id) => ({ id }))
          break
        }
        case 'claude-code': {
          const status = await this.checkClaudeCodeStatus()
          if (!status.installed) {
            return { available: false, models: [], error: 'Claude Code CLI is not installed' }
          }
          if (!status.authenticated) {
            return {
              available: false,
              models: [],
              error:
                'Claude Code CLI is not authenticated. Run "claude" in your terminal to log in.'
            }
          }
          // Use CLI aliases — they always resolve to the latest model version
          models = [
            { id: 'sonnet', displayName: 'Claude Sonnet (latest)' },
            { id: 'opus', displayName: 'Claude Opus (latest)' },
            { id: 'haiku', displayName: 'Claude Haiku (latest)' }
          ]
          break
        }
        default:
          return { available: false, models: [], error: `Unknown provider: ${provider}` }
      }

      // Update cache
      this.modelListCache.set(provider, {
        models,
        apiKeyHash: this.getProviderKeyHash(provider, settings) || '',
        fetchedAt: Date.now()
      })

      return { available: true, models }
    } catch (error) {
      logger.error(`Failed to fetch models for ${provider}:`, error)

      // Return stale cache if available
      const staleCache = this.modelListCache.get(provider)
      if (staleCache) {
        return {
          available: true,
          models: staleCache.models,
          fromCache: true,
          error: `Using cached models. Refresh failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      }

      return {
        available: false,
        models: [],
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }

  /**
   * Get the API key hash for a provider (for cache invalidation)
   */
  private getProviderKeyHash(provider: AIProvider, settings: AISettings): string | null {
    switch (provider) {
      case 'anthropic':
        return settings.anthropicApiKey ? this.hashApiKey(settings.anthropicApiKey) : null
      case 'openai':
        return settings.openaiApiKey ? this.hashApiKey(settings.openaiApiKey) : null
      case 'google':
        return settings.googleApiKey ? this.hashApiKey(settings.googleApiKey) : null
      default:
        return null
    }
  }

  /**
   * Fetch available models from Anthropic API
   */
  private async getAnthropicModels(settings: AISettings): Promise<AIModelInfo[]> {
    const apiKey = settings.anthropicApiKey
    if (!apiKey) throw new Error('Anthropic API key not configured')

    const response = await fetch('https://api.anthropic.com/v1/models?limit=100', {
      method: 'GET',
      headers: {
        'X-Api-Key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(5000)
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new Error(`Anthropic API returned ${response.status}: ${errorText}`)
    }

    const data = (await response.json()) as {
      data: Array<{ id: string; display_name?: string; created_at?: string }>
    }

    return (data.data || [])
      .map((m) => ({
        id: m.id,
        displayName: m.display_name
      }))
      .sort((a, b) => {
        // Newest first (display_name or id as fallback for ordering)
        return (b.id || '').localeCompare(a.id || '')
      })
  }

  /**
   * Fetch available models from OpenAI API, filtered to chat models only
   */
  private async getOpenAIModels(settings: AISettings): Promise<AIModelInfo[]> {
    const apiKey = settings.openaiApiKey
    if (!apiKey) throw new Error('OpenAI API key not configured')

    const response = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(5000)
    })

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new Error(`OpenAI API returned ${response.status}: ${errorText}`)
    }

    const data = (await response.json()) as {
      data: Array<{ id: string; created: number; owned_by: string }>
    }

    return (data.data || [])
      .filter((m) => {
        const id = m.id.toLowerCase()
        // Must match at least one allowed prefix
        const hasAllowedPrefix = OPENAI_CHAT_MODEL_PREFIXES.some((prefix) =>
          id.startsWith(prefix)
        )
        if (!hasAllowedPrefix) return false
        // Must not contain any excluded pattern
        return !OPENAI_MODEL_EXCLUDES.some((exclude) => id.includes(exclude))
      })
      .map((m) => ({ id: m.id }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * Fetch available models from Google Gemini API
   */
  private async getGoogleModels(settings: AISettings): Promise<AIModelInfo[]> {
    const apiKey = settings.googleApiKey
    if (!apiKey) throw new Error('Google API key not configured')

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(apiKey)}&pageSize=100`,
      {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000)
      }
    )

    if (!response.ok) {
      const errorText = await response.text().catch(() => '')
      throw new Error(`Google API returned ${response.status}: ${errorText}`)
    }

    const data = (await response.json()) as {
      models: Array<{
        name: string
        displayName?: string
        supportedGenerationMethods?: string[]
      }>
    }

    return (data.models || [])
      .filter((m) => {
        // Only models that support content generation
        const methods = m.supportedGenerationMethods || []
        if (!methods.includes('generateContent')) return false
        // Only Gemini models
        return m.name.startsWith('models/gemini')
      })
      .map((m) => ({
        id: m.name.replace('models/', ''),
        displayName: m.displayName
      }))
      .sort((a, b) => a.id.localeCompare(b.id))
  }

  /**
   * Check if Ollama is installed and running, and get list of installed models
   */
  async getOllamaModels(): Promise<{ available: boolean; models: string[]; error?: string }> {
    const settings = settingsService.get('ai') as AISettings
    const baseUrl = settings.ollamaBaseUrl || AIService.DEFAULT_OLLAMA_URL

    try {
      // Use the Ollama API to get list of models
      const response = await fetch(`${baseUrl}/api/tags`, {
        method: 'GET',
        headers: { 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000) // 5 second timeout
      })

      if (!response.ok) {
        return {
          available: false,
          models: [],
          error: `Ollama returned status ${response.status}`
        }
      }

      const data = (await response.json()) as { models?: Array<{ name: string; model?: string }> }
      const models = (data.models || []).map((m) => m.name || m.model || '').filter(Boolean)

      return {
        available: true,
        models: models.length > 0 ? models : []
      }
    } catch (error) {
      // Check if it's a connection error (Ollama not running)
      if (error instanceof Error) {
        if (error.name === 'AbortError') {
          return { available: false, models: [], error: 'Connection timed out' }
        }
        if (error.message.includes('ECONNREFUSED') || error.message.includes('fetch failed')) {
          return { available: false, models: [], error: 'Ollama is not running' }
        }
      }
      return {
        available: false,
        models: [],
        error: error instanceof Error ? error.message : 'Unknown error'
      }
    }
  }
}

// Export singleton instance
export const aiService = new AIService()

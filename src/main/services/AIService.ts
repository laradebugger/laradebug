import { EventEmitter } from 'events'
import { generateText, type LanguageModel } from 'ai'
import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { logger } from './LoggerService'
import { databaseService } from './DatabaseService'
import { migrationService } from './MigrationService'
import { breakGlassService } from './breakGlass'
import { buildProposalMessages, parseProposal } from './ai/proposeSql'
import { serial } from '../utils/serial'

// The model's database reads, one at a time across every conversation
const databaseReads = serial()
import { settingsService } from './SettingsService'
import { ToolRequests } from './ai/toolRequests'
import { streamVercel } from './ai/vercelChat'
import { streamClaudeCode, loadAgentSdk } from './ai/claudeCodeChat'
import { describeAIError, claudeCodeError } from './ai/errors'
import { resolveClaudeBinary, checkClaudeCodeStatus, openClaudeLogin } from './ai/claudeBinary'
import { listClaudeCodeModels } from './ai/claudeModels'
import type { ChatEmitter } from './ai/events'
import type {
  AIMessage,
  BreakGlassEntry,
  DbToolContext,
  ProposeSqlRequest,
  ProposeSqlReply,
  AISettings,
  AIProvider,
  AIModelInfo,
  AIModelFetchResult,
  AIErrorKind,
  AIStreamErrorEvent,
  ExecutionResult,
  ToolAnswer,
  ToolRequest,
  ToolRequestWithdrawn,
  ToolActivityEvent
} from '../../shared/types'
import { AI_AUTOCOMPLETE_MODEL_DEFAULTS } from '../../shared/types'

export interface AICompletionRequest {
  code: string
  cursorOffset: number
  language: string
  contextLines: number
  maxTokens: number
}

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

/**
 * The AI assistant as the IPC layer sees it. The chat loops live in
 * ./ai; this class picks one, owns the model instances and the tool
 * requests, and turns loop events into EventEmitter events.
 */
export class AIService extends EventEmitter {
  private activeStreams = new Map<string, AbortController>()
  private requests = new ToolRequests()
  // Cache model instances to avoid recreating on every request
  private modelCache: Map<string, CachedModel> = new Map()
  // Cache fetched model lists per provider
  private modelListCache: Map<string, CachedModelList> = new Map()
  // Claude Code SDK session ids, for multi-turn conversations
  private claudeCodeSessions: Map<string, string> = new Map()
  /** The Claude Code sessions by conversation id, for the saved threads (ConversationService) */
  readonly sessions = {
    get: (id: string) => this.claudeCodeSessions.get(id),
    set: (id: string, session: string) => this.claudeCodeSessions.set(id, session),
    delete: (id: string) => this.claudeCodeSessions.delete(id)
  }

  constructor() {
    super()
    this.requests.on('request', (request: ToolRequest) => this.emit('toolRequest', request))
    this.requests.on('withdrawn', (event: ToolRequestWithdrawn) =>
      this.emit('toolRequestWithdrawn', event)
    )
  }

  /** Stop the tool request sweeper (shutdown and tests). */
  stop(): void {
    this.requests.stop()
  }

  private emitter(): ChatEmitter {
    return {
      streamChunk: (chunk) => this.emit('streamChunk', chunk),
      toolActivity: (activity: ToolActivityEvent) => this.emit('toolActivity', activity),
      streamError: (error: AIStreamErrorEvent) => this.emit('streamError', error)
    }
  }

  /**
   * One assistant turn. Errors never throw out of here: they reach the
   * renderer as a streamError with a kind the panel can act on.
   */
  async streamMessage(
    conversationId: string,
    messages: AIMessage[],
    projectPath?: string,
    database?: DbToolContext
  ): Promise<void> {
    const settings = settingsService.get('ai') as AISettings
    const provider = settings.provider
    // Break glass on this project: the last user message carries its end, for the context block
    const glassUntil = projectPath ? breakGlassService.active(projectPath) : null
    if (glassUntil) {
      const last = messages.map((m) => m.role).lastIndexOf('user')
      if (last !== -1) {
        const hhmm = new Date(glassUntil).toTimeString().slice(0, 5)
        messages = messages.map((m, i) => (i === last ? { ...m, breakGlassUntil: hhmm } : m))
      }
    }
    const controller = new AbortController()
    this.activeStreams.set(conversationId, controller)
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`
    const emit = this.emitter()
    const run = {
      conversationId,
      messageId,
      messages,
      projectPath,
      settings,
      signal: controller.signal,
      emit,
      requests: this.requests,
      breakGlass: {
        active: (p: string) => breakGlassService.active(p) !== null,
        record: (e: Omit<BreakGlassEntry, 'at'>) => breakGlassService.record(e)
      },
      // The drawer's connection travels with the message; the database tools exist only then
      ...(database
        ? {
            database,
            // one reader at a time: the runner refuses past five per pool
            db: {
              describe: (ctx: DbToolContext, table: string) =>
                databaseReads(() => databaseService.describeTable(ctx, table)),
              query: (ctx: DbToolContext, sql: string) =>
                databaseReads(() => databaseService.queryForModel(ctx, sql)),
              dryRun: (ctx: DbToolContext, sql: string) =>
                databaseReads(() => databaseService.dryRun(ctx, sql)),
              affecting: (ctx: DbToolContext, sql: string, expected: number | null) =>
                databaseReads(() => databaseService.affecting(ctx, sql, expected)),
              environment: (ctx: DbToolContext) => databaseReads(() => databaseService.assess(ctx)),
              runDdl: (ctx: DbToolContext, sql: string) =>
                databaseReads(() => databaseService.runDdl(ctx, sql))
            },
            migrations: {
              pretend: (ctx: DbToolContext, source: string) =>
                databaseReads(() => migrationService.pretend(ctx, source)),
              existing: (projectPath: string) => migrationService.existing(projectPath)
            }
          }
        : {})
    }

    try {
      if (provider === 'claude-code') {
        const sessionId = this.claudeCodeSessions.get(conversationId)
        // Check the login on every turn (a cheap local subprocess) so a logged-out
        // CLI shows the card before any tokens are spent, also mid-conversation
        const status = await checkClaudeCodeStatus()
        if (!status.installed) {
          emit.streamError({
            conversationId,
            error: claudeCodeError('unknown', { detail: 'Claude Code CLI is not installed.' })
          })
          return
        }
        if (!status.authenticated) {
          emit.streamError({ conversationId, error: claudeCodeError('not_logged_in') })
          return
        }
        const claudePath = resolveClaudeBinary()
        if (!claudePath) {
          emit.streamError({
            conversationId,
            error: claudeCodeError('unknown', { detail: 'Claude Code CLI is not installed.' })
          })
          return
        }
        // Stop pressed during the status check: nothing to start
        if (controller.signal.aborted) return
        await streamClaudeCode(run, {
          projectPath,
          sessionId,
          claudePath,
          onSession: (id) => this.claudeCodeSessions.set(conversationId, id)
        })
        return
      }

      let model: LanguageModel
      try {
        model = this.getModel()
      } catch (error) {
        emit.streamError({
          conversationId,
          error: {
            kind: 'auth',
            message: error instanceof Error ? error.message : 'API key not configured',
            provider
          }
        })
        return
      }
      await streamVercel(run, model, provider, projectPath)
    } catch (error) {
      const info = describeAIError(error, provider)
      if (info.kind !== 'cancelled') {
        logger.error('AI stream failed:', info.message)
        emit.streamError({ conversationId, error: info })
      }
    } finally {
      // A newer turn may own the slot by now; only forget our own controller
      if (this.activeStreams.get(conversationId) === controller) {
        this.activeStreams.delete(conversationId)
      }
    }
  }

  /** The renderer ran approved code; hand the whole result to the waiting tool. */
  resolveToolResult(toolCallId: string, result: ExecutionResult): void {
    if (!this.requests.resolveRun(toolCallId, result)) {
      logger.warn(`No pending run request: ${toolCallId}`)
    }
  }

  answerToolRequest(id: string, answer: ToolAnswer): void {
    if (!this.requests.answer(id, answer)) logger.warn(`No pending tool request: ${id}`)
  }

  cancelStream(conversationId: string): void {
    this.activeStreams.get(conversationId)?.abort()
    this.activeStreams.delete(conversationId)
    this.requests.rejectAll(conversationId, 'cancelled by the user')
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

  checkClaudeCodeStatus(): ReturnType<typeof checkClaudeCodeStatus> {
    return checkClaudeCodeStatus()
  }

  openClaudeLogin(): ReturnType<typeof openClaudeLogin> {
    return openClaudeLogin()
  }

  /**
   * Test connection with current settings; the error is worded like the chat's cards
   */
  async testConnection(): Promise<{ success: boolean; error?: string; kind?: AIErrorKind }> {
    const settings = settingsService.get('ai') as AISettings
    try {
      if (settings.provider === 'claude-code') {
        const status = await checkClaudeCodeStatus()
        if (!status.installed) {
          return { success: false, error: 'Claude Code CLI is not installed.', kind: 'unknown' }
        }
        if (!status.authenticated) {
          return { success: false, error: 'Claude Code is not logged in.', kind: 'auth' }
        }
        return { success: true }
      }
      // generateText instead of streamText so a failure is a thrown error
      await generateText({
        model: this.getModel(),
        messages: [{ role: 'user', content: 'Say "ok".' }]
      })
      return { success: true }
    } catch (error) {
      const info = describeAIError(error, settings.provider)
      logger.error('AI test connection failed:', info.message)
      return { success: false, error: info.message, kind: info.kind }
    }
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
   * Simple non-streaming chat for quick AI interactions (e.g., SQL generation)
   */
  /** The SQL tab's ask line: one chat turn on the configured provider, parsed into a proposal */
  async proposeSql(request: ProposeSqlRequest): Promise<ProposeSqlReply> {
    const reply = await this.chat(buildProposalMessages(request))
    if (reply.error || !reply.content) return { error: reply.error ?? 'No answer' }
    return parseProposal(reply.content)
  }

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
        const modelName = settings.model || 'opus'

        let resultText = ''
        const claudePath = resolveClaudeBinary()
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const queryOptions: any = {
          systemPrompt: systemMessage?.content,
          model: modelName,
          tools: [],
          allowedTools: [],
          settingSources: [],
          maxTurns: 1,
          ...(claudePath && { pathToClaudeCodeExecutable: claudePath })
        }

        const { query } = await loadAgentSdk()
        for await (const message of query({ prompt, options: queryOptions })) {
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
          // Live from the SDK, so a new model appears without a release; a failure is reported, never papered over
          const claudePath = resolveClaudeBinary()
          if (!claudePath) {
            return { available: false, models: [], error: 'Claude Code CLI is not installed' }
          }
          models = await listClaudeCodeModels(claudePath)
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
          error: `Using cached models. Refresh failed: ${describeAIError(error, provider).message}`
        }
      }

      return {
        available: false,
        models: [],
        error: describeAIError(error, provider).message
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
        const hasAllowedPrefix = OPENAI_CHAT_MODEL_PREFIXES.some((prefix) => id.startsWith(prefix))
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

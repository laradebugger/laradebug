import { APICallError, NoSuchModelError } from '@ai-sdk/provider'
import { RetryError } from 'ai'
import type { AIErrorInfo, AIProvider } from '../../../shared/types'

export const CLAUDE_CODE_MAX_TURNS = 30

const LABELS: Record<AIProvider, string> = {
  anthropic: 'Anthropic',
  openai: 'OpenAI',
  google: 'Google',
  ollama: 'Ollama',
  'claude-code': 'Claude Code'
}

const HOSTS: Record<AIProvider, string> = {
  anthropic: 'api.anthropic.com',
  openai: 'api.openai.com',
  google: 'generativelanguage.googleapis.com',
  ollama: 'Ollama',
  'claude-code': 'claude.ai'
}

export function providerLabel(provider: AIProvider): string {
  return LABELS[provider]
}

export function providerHost(provider: AIProvider): string {
  return HOSTS[provider]
}

export type ClaudeCodeErrorCode =
  | 'authentication_failed'
  | 'billing_error'
  | 'rate_limit'
  | 'invalid_request'
  | 'server_error'
  | 'unknown'
  | 'max_output_tokens'
  | 'not_logged_in'
  | 'max_turns'

function info(kind: AIErrorInfo['kind'], message: string, provider: AIProvider): AIErrorInfo {
  return { kind, message, provider }
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return 'Unknown error'
  }
}

function modelFromBody(body: string): string | null {
  const m = body.match(/model[`'":\s]+([A-Za-z0-9._:-]+)/i)
  return m ? m[1] : null
}

/** A readable, provider-named description of a failure from the Vercel SDK or fetch. */
export function describeAIError(error: unknown, provider: AIProvider): AIErrorInfo {
  const label = providerLabel(provider)

  if (error instanceof Error && error.name === 'AbortError') {
    return info('cancelled', '', provider)
  }

  // A retry wrapper carries the last real error
  if (RetryError.isInstance(error) && error.lastError) {
    return describeAIError(error.lastError, provider)
  }

  if (NoSuchModelError.isInstance(error)) {
    return info('model', `Model \`${error.modelId}\` is not available on ${label}.`, provider)
  }

  if (APICallError.isInstance(error)) {
    const body = (error.responseBody ?? '').toLowerCase()
    const status = error.statusCode ?? 0
    const retryAfter = error.responseHeaders?.['retry-after']

    if (
      status === 401 ||
      status === 403 ||
      /invalid (x-)?api[ -]?key|authentication|incorrect api key/.test(body)
    ) {
      return info('auth', `${label} rejected the API key.`, provider)
    }
    if (status === 402 || /credit balance|insufficient_quota|billing/.test(body)) {
      return info('billing', `${label} account is out of credits.`, provider)
    }
    if (status === 404 || /model_not_found|does not exist|not found/.test(body)) {
      const model = modelFromBody(error.responseBody ?? '')
      return info(
        'model',
        model
          ? `Model \`${model}\` is not available on ${label}.`
          : `Model is not available on ${label}.`,
        provider
      )
    }
    if (status === 429) {
      const wait = retryAfter ? ` Try again in ${retryAfter} s.` : ''
      return info('rate-limit', `Rate limited by ${label} — wait a moment.${wait}`, provider)
    }
    if (status >= 500) {
      return info('unknown', `${label} returned a server error (${status}).`, provider)
    }
  }

  const text = messageOf(error)
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|network|timed? ?out/i.test(text)) {
    return info(
      'network',
      provider === 'ollama'
        ? 'Ollama is not running.'
        : `Could not reach ${providerHost(provider)}.`,
      provider
    )
  }

  return info('unknown', text, provider)
}

const RATE_LIMIT_NAMES: Record<string, string> = {
  five_hour: 'five-hour',
  seven_day: 'seven-day',
  seven_day_opus: 'seven-day Opus',
  seven_day_sonnet: 'seven-day Sonnet',
  overage: 'overage'
}

/** The Claude Code SDK reports conditions by code rather than by exception. */
export function claudeCodeError(
  code: ClaudeCodeErrorCode,
  extra: { resetsAt?: number; rateLimitType?: string; detail?: string } = {}
): AIErrorInfo {
  const provider: AIProvider = 'claude-code'
  switch (code) {
    case 'not_logged_in':
    case 'authentication_failed':
      return info('auth', 'Claude Code is not logged in.', provider)
    case 'billing_error':
      return info('billing', "Your Claude plan can't be billed for this request.", provider)
    case 'rate_limit': {
      const name = extra.rateLimitType
        ? `${RATE_LIMIT_NAMES[extra.rateLimitType] ?? extra.rateLimitType} `
        : ''
      const at = extra.resetsAt
        ? ` — resets at ${new Date(extra.resetsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : ''
      return {
        kind: 'rate-limit',
        message: `Claude ${name}usage limit reached${at}.`,
        provider,
        resetsAt: extra.resetsAt
      }
    }
    case 'max_turns':
      return info('limit', `Stopped after ${CLAUDE_CODE_MAX_TURNS} turns.`, provider)
    case 'max_output_tokens':
      return info('limit', 'The reply hit the output limit.', provider)
    default:
      return info('unknown', extra.detail || `Claude Code failed (${code}).`, provider)
  }
}

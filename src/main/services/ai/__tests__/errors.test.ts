import { describe, it, expect } from 'vitest'
import { APICallError, NoSuchModelError } from '@ai-sdk/provider'
import { describeAIError, claudeCodeError } from '../errors'

function apiError(statusCode: number, body = '', message = `HTTP ${statusCode}`) {
  return new APICallError({
    message,
    url: 'https://api.anthropic.com/v1/messages',
    requestBodyValues: {},
    statusCode,
    responseBody: body,
    isRetryable: statusCode === 429 || statusCode >= 500
  })
}

describe('describeAIError', () => {
  it('maps HTTP statuses to kinds with the provider named', () => {
    expect(describeAIError(apiError(401), 'anthropic')).toMatchObject({
      kind: 'auth',
      message: 'Anthropic rejected the API key.'
    })
    expect(describeAIError(apiError(403), 'openai').kind).toBe('auth')
    expect(describeAIError(apiError(402), 'openai')).toMatchObject({
      kind: 'billing',
      message: 'OpenAI account is out of credits.'
    })
    expect(describeAIError(apiError(404), 'google')).toMatchObject({ kind: 'model' })
    expect(describeAIError(apiError(429), 'google')).toMatchObject({
      kind: 'rate-limit',
      message: 'Rate limited by Google — wait a moment.'
    })
  })

  it('reads the body when the status is unhelpful', () => {
    expect(
      describeAIError(
        apiError(400, '{"error":{"message":"Your credit balance is too low"}}'),
        'anthropic'
      ).kind
    ).toBe('billing')
    expect(describeAIError(apiError(400, 'insufficient_quota'), 'openai').kind).toBe('billing')
    expect(describeAIError(apiError(400, 'invalid x-api-key'), 'anthropic').kind).toBe('auth')
    expect(describeAIError(apiError(400, 'model_not_found: gpt-9'), 'openai').kind).toBe('model')
  })

  it('names the model when the SDK says it does not exist', () => {
    const err = new NoSuchModelError({ modelId: 'gpt-9', modelType: 'languageModel' })
    expect(describeAIError(err, 'openai')).toMatchObject({
      kind: 'model',
      message: 'Model `gpt-9` is not available on OpenAI.'
    })
  })

  it('recognises network failures and Ollama being down', () => {
    expect(describeAIError(new TypeError('fetch failed'), 'anthropic')).toMatchObject({
      kind: 'network',
      message: 'Could not reach api.anthropic.com.'
    })
    expect(
      describeAIError(new Error('connect ECONNREFUSED 127.0.0.1:11434'), 'ollama')
    ).toMatchObject({
      kind: 'network',
      message: 'Ollama is not running.'
    })
  })

  it('treats aborts as cancelled with no message', () => {
    const abort = new Error('aborted')
    abort.name = 'AbortError'
    expect(describeAIError(abort, 'openai')).toEqual({
      kind: 'cancelled',
      message: '',
      provider: 'openai'
    })
  })

  it('falls back to the message for anything else', () => {
    expect(describeAIError(new Error('weird'), 'google')).toMatchObject({
      kind: 'unknown',
      message: 'weird'
    })
    expect(describeAIError('plain string', 'google').message).toBe('plain string')
  })

  it('describes Claude Code conditions', () => {
    expect(claudeCodeError('not_logged_in')).toMatchObject({
      kind: 'auth',
      message: 'Claude Code is not logged in.',
      provider: 'claude-code'
    })
    expect(claudeCodeError('authentication_failed').kind).toBe('auth')
    expect(claudeCodeError('billing_error')).toMatchObject({ kind: 'billing' })
    const at = Date.UTC(2026, 9, 3, 12, 30)
    const rate = claudeCodeError('rate_limit', { resetsAt: at, rateLimitType: 'five_hour' })
    expect(rate.kind).toBe('rate-limit')
    expect(rate.resetsAt).toBe(at)
    // the clock follows the user's locale: "14:30" or "02:30 PM"
    expect(rate.message).toMatch(
      /^Claude five-hour usage limit reached — resets at \d{1,2}:\d{2}( [AP]M)?\.$/i
    )
    expect(claudeCodeError('max_turns')).toMatchObject({
      kind: 'limit',
      message: 'Stopped after 30 turns.'
    })
  })
})

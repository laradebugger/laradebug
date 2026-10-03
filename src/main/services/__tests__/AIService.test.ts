import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('electron-store', async () => ({
  default: (await import('./mocks/mockElectronStore')).MockElectronStore
}))
const secureValues = vi.hoisted(() => new Map<string, string>())
vi.mock('../SecureStorageService', () => ({
  secureStorageService: {
    getSecureValue: (key: string) => secureValues.get(key) ?? null,
    setSecureValue: (key: string, value: string) => {
      secureValues.set(key, value)
    },
    deleteSecureValue: (key: string) => {
      secureValues.delete(key)
    }
  }
}))
vi.mock('../ai/vercelChat', () => ({ streamVercel: vi.fn(async () => {}) }))
vi.mock('../ai/claudeCodeChat', () => ({ streamClaudeCode: vi.fn(async () => {}) }))
vi.mock('../ai/claudeBinary', () => ({
  resolveClaudeBinary: () => '/usr/local/bin/claude',
  checkClaudeCodeStatus: vi.fn(async () => ({ installed: true, authenticated: false })),
  openClaudeLogin: vi.fn(async () => ({ opened: true, command: 'claude auth login' }))
}))

import { AIService } from '../AIService'
import { settingsService } from '../SettingsService'
import { streamVercel } from '../ai/vercelChat'
import { streamClaudeCode } from '../ai/claudeCodeChat'
import { checkClaudeCodeStatus } from '../ai/claudeBinary'

const user = [{ id: 'u', role: 'user' as const, content: 'hi', timestamp: '' }]

describe('AIService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows the login card before spending tokens when Claude Code is logged out', async () => {
    settingsService.update({
      ai: { ...settingsService.get('ai'), enabled: true, provider: 'claude-code' }
    })
    const service = new AIService()
    const errors: unknown[] = []
    service.on('streamError', (e) => errors.push(e))

    await service.streamMessage('c1', user)

    expect(streamClaudeCode).not.toHaveBeenCalled()
    expect(errors[0]).toMatchObject({ conversationId: 'c1', error: { kind: 'auth' } })
    service.stop()
  })

  it('shows the login card on a later turn too, after the CLI logged out', async () => {
    settingsService.update({
      ai: { ...settingsService.get('ai'), enabled: true, provider: 'claude-code' }
    })
    vi.mocked(checkClaudeCodeStatus)
      .mockResolvedValueOnce({ installed: true, authenticated: true })
      .mockResolvedValueOnce({ installed: true, authenticated: false })
    vi.mocked(streamClaudeCode).mockImplementationOnce(async (_run, opts) => opts.onSession('s1'))
    const service = new AIService()
    const errors: unknown[] = []
    service.on('streamError', (e) => errors.push(e))

    await service.streamMessage('c1', user)
    await service.streamMessage('c1', user)

    expect(streamClaudeCode).toHaveBeenCalledTimes(1)
    expect(errors).toEqual([
      { conversationId: 'c1', error: expect.objectContaining({ kind: 'auth' }) }
    ])
    service.stop()
  })

  it('routes API providers to the Vercel loop with the provider and project path', async () => {
    settingsService.update({
      ai: {
        ...settingsService.get('ai'),
        enabled: true,
        provider: 'anthropic',
        anthropicApiKey: 'sk-test',
        model: 'claude-x'
      }
    })
    const service = new AIService()

    await service.streamMessage('c1', user, { projectPath: '/proj' })

    expect(streamVercel).toHaveBeenCalledTimes(1)
    const [run, , provider, projectPath] = vi.mocked(streamVercel).mock.calls[0]
    expect(run.conversationId).toBe('c1')
    expect(provider).toBe('anthropic')
    expect(projectPath).toBe('/proj')
    service.stop()
  })

  it('reports a missing key as an auth error instead of throwing', async () => {
    settingsService.update({
      ai: { ...settingsService.get('ai'), enabled: true, provider: 'openai', openaiApiKey: '' }
    })
    const service = new AIService()
    const errors: unknown[] = []
    service.on('streamError', (e) => errors.push(e))

    await service.streamMessage('c1', user)

    expect(errors[0]).toMatchObject({ error: { kind: 'auth', provider: 'openai' } })
    service.stop()
  })

  it('keeps Stop working when a new turn starts while the old one is still unwinding', async () => {
    settingsService.update({
      ai: {
        ...settingsService.get('ai'),
        enabled: true,
        provider: 'anthropic',
        anthropicApiKey: 'sk-test'
      }
    })
    const service = new AIService()
    const signals: AbortSignal[] = []
    let finishFirst!: () => void
    vi.mocked(streamVercel)
      .mockImplementationOnce(async (run) => {
        signals.push(run.signal)
        await new Promise<void>((resolve) => (finishFirst = resolve))
      })
      .mockImplementationOnce(async (run) => {
        signals.push(run.signal)
        await new Promise<void>((resolve) => run.signal.addEventListener('abort', () => resolve()))
      })

    const first = service.streamMessage('c1', user, { projectPath: '/proj' })
    await vi.waitFor(() => expect(signals.length).toBe(1))
    const second = service.streamMessage('c1', user, { projectPath: '/proj' })
    await vi.waitFor(() => expect(signals.length).toBe(2))
    finishFirst()
    await first

    service.cancelStream('c1')
    await second

    expect(signals[1].aborted).toBe(true)
    service.stop()
  })

  it('cancelling rejects that conversation’s tool requests', async () => {
    settingsService.update({
      ai: {
        ...settingsService.get('ai'),
        enabled: true,
        provider: 'anthropic',
        anthropicApiKey: 'sk-test'
      }
    })
    const service = new AIService()
    const seen: unknown[] = []
    service.on('toolRequest', (r) => seen.push(r))
    vi.mocked(streamVercel).mockImplementationOnce(async (run) => {
      await run.requests.request({
        id: 'r1',
        conversationId: 'c1',
        kind: 'run',
        toolName: 'execute_tinker',
        input: {},
        canAlwaysAllow: false,
        description: ''
      })
    })
    const pending = service.streamMessage('c1', user, { projectPath: '/proj' })
    await vi.waitFor(() => expect(seen.length).toBe(1))

    service.cancelStream('c1')
    await pending
    service.stop()
  })
})

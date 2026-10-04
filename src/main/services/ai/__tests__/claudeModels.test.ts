import { describe, it, expect, vi } from 'vitest'
import { listClaudeCodeModels } from '../claudeModels'

describe('listClaudeCodeModels', () => {
  it('asks a query that never sends a message for its models, then aborts it', async () => {
    const supportedModels = vi.fn(async () => [
      { value: 'claude-sonnet-4-5', displayName: 'Sonnet 4.5', description: 'd' }
    ])
    let aborted = false
    const query = vi.fn((args: { options: { abortController: AbortController } }) => {
      args.options.abortController.signal.addEventListener('abort', () => (aborted = true))
      return { supportedModels, [Symbol.asyncIterator]: async function* () {} }
    })
    const models = await listClaudeCodeModels('/usr/local/bin/claude', { query } as never)
    expect(models).toEqual([{ id: 'claude-sonnet-4-5', displayName: 'Sonnet 4.5' }])
    const options = (query.mock.calls[0][0] as { options: Record<string, unknown> }).options
    expect(options.pathToClaudeCodeExecutable).toBe('/usr/local/bin/claude')
    expect(options.settingSources).toEqual([])
    expect(aborted).toBe(true)
  })

  it('reports a failure instead of a built-in list', async () => {
    const query = vi.fn(() => ({
      supportedModels: async () => {
        throw new Error('no cli')
      },
      [Symbol.asyncIterator]: async function* () {}
    }))
    await expect(listClaudeCodeModels('/x', { query } as never)).rejects.toThrow('no cli')
  })
})

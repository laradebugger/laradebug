import { describe, it, expect, vi } from 'vitest'
import { ToolRequests } from '../toolRequests'
import type { ToolRequest } from '../../../../shared/types'
import { createMockExecutionResult } from '../../__tests__/testUtils'

function req(overrides: Partial<ToolRequest> = {}): ToolRequest {
  return {
    id: 'call-1',
    conversationId: 'conv-1',
    kind: 'run',
    toolName: 'execute_tinker',
    input: { code: '1 + 1' },
    canAlwaysAllow: false,
    description: 'Run PHP in Tinker',
    ...overrides
  }
}

describe('ToolRequests', () => {
  it('emits the request and resolves a run with the execution result', async () => {
    const requests = new ToolRequests()
    const seen = vi.fn()
    requests.on('request', seen)

    const outcome = requests.request(req())
    const result = createMockExecutionResult()
    expect(requests.resolveRun('call-1', result)).toBe(true)

    expect(seen).toHaveBeenCalledWith(req())
    expect(await outcome).toEqual({ type: 'result', result })
    requests.stop()
  })

  it('resolves a permission with allow, always and deny', async () => {
    const requests = new ToolRequests()
    const a = requests.request(req({ id: 'p1', kind: 'permission', toolName: 'Bash' }))
    const b = requests.request(req({ id: 'p2', kind: 'permission', toolName: 'Bash' }))
    const c = requests.request(req({ id: 'p3', kind: 'permission', toolName: 'Bash' }))

    requests.answer('p1', { behavior: 'allow' })
    requests.answer('p2', { behavior: 'allow', always: true })
    requests.answer('p3', { behavior: 'deny' })

    expect(await a).toEqual({ type: 'allow', always: false })
    expect(await b).toEqual({ type: 'allow', always: true })
    expect(await c).toEqual({ type: 'deny' })
    requests.stop()
  })

  it('returns false for an unknown or already answered id', () => {
    const requests = new ToolRequests()
    expect(requests.answer('nope', { behavior: 'deny' })).toBe(false)
    requests.request(req({ id: 'p1', kind: 'permission' }))
    expect(requests.answer('p1', { behavior: 'deny' })).toBe(true)
    expect(requests.answer('p1', { behavior: 'deny' })).toBe(false)
    requests.stop()
  })

  it('rejectAll cancels only that conversation', async () => {
    const requests = new ToolRequests()
    const mine = requests.request(req({ id: 'a', conversationId: 'conv-1' }))
    const other = requests.request(req({ id: 'b', conversationId: 'conv-2' }))

    requests.rejectAll('conv-1', 'cancelled by the user')

    expect(await mine).toEqual({ type: 'cancelled', reason: 'cancelled by the user' })
    requests.answer('b', { behavior: 'deny' })
    expect(await other).toEqual({ type: 'deny' })
    requests.stop()
  })

  it('announces withdrawn requests, but not answered ones', async () => {
    const requests = new ToolRequests()
    const withdrawn = vi.fn()
    requests.on('withdrawn', withdrawn)
    requests.request(req({ id: 'a' }))
    requests.request(req({ id: 'b', kind: 'permission' }))
    requests.request(req({ id: 'c' }))

    requests.answer('b', { behavior: 'deny' })
    requests.rejectAll('conv-1', 'cancelled by the user')
    requests.request(req({ id: 'd' }))
    requests.sweep(Date.now() + 10 * 60 * 1000)

    expect(withdrawn.mock.calls.map((c) => [c[0].id, c[0].reason])).toEqual([
      ['a', 'cancelled by the user'],
      ['c', 'cancelled by the user'],
      ['d', 'timed out']
    ])
    requests.stop()
  })

  it('sweep cancels requests older than five minutes', async () => {
    const requests = new ToolRequests()
    const old = requests.request(req({ id: 'old' }))
    requests.sweep(Date.now() + 5 * 60 * 1000 + 1)
    expect(await old).toEqual({ type: 'cancelled', reason: 'timed out' })
    requests.stop()
  })
  it('carries the deny message to the tool', async () => {
    const requests = new ToolRequests()
    const p = requests.request(req({ id: 'r1' }))
    requests.answer('r1', { behavior: 'deny', message: 'wait for the user' })
    expect(await p).toEqual({ type: 'deny', message: 'wait for the user' })
    requests.stop()
  })
  it("maps a write card's Commit and Stage answers", async () => {
    const requests = new ToolRequests()
    const a = requests.request(req({ id: 'w1', kind: 'write' }))
    const b = requests.request(req({ id: 'w2', kind: 'write' }))
    requests.answer('w1', { behavior: 'commit' })
    requests.answer('w2', { behavior: 'stage' })
    expect(await a).toEqual({ type: 'commit' })
    expect(await b).toEqual({ type: 'stage' })
    requests.stop()
  })

  it('maps a migration card answer to a migration outcome', async () => {
    const requests = new ToolRequests()
    const pending = requests.request({
      id: 'm1',
      conversationId: 'c',
      kind: 'migration',
      toolName: 'propose_migration',
      input: {},
      canAlwaysAllow: false,
      description: 'Add x'
    })
    const answer = {
      outcome: 'written' as const,
      path: 'database/migrations/2026_10_05_101500_add_x.php'
    }
    requests.answer('m1', { behavior: 'migration', answer })
    expect(await pending).toEqual({ type: 'migration', answer })
    requests.stop()
  })
})

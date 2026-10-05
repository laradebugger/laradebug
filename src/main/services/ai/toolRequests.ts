import { EventEmitter } from 'events'
import type {
  ExecutionResult,
  MigrationAnswer,
  ToolAnswer,
  ToolRequest,
  ToolRequestWithdrawn
} from '../../../shared/types'

export type ToolRequestOutcome =
  | { type: 'result'; result: ExecutionResult }
  | { type: 'allow'; always: boolean }
  | { type: 'deny'; message?: string }
  | { type: 'commit' }
  | { type: 'stage' }
  | { type: 'migration'; answer: MigrationAnswer }
  | { type: 'cancelled'; reason: string }

interface Pending {
  request: ToolRequest
  resolve: (outcome: ToolRequestOutcome) => void
  createdAt: number
}

export const TOOL_REQUEST_TIMEOUT_MS = 5 * 60 * 1000
const SWEEP_INTERVAL_MS = 60 * 1000

/**
 * Tools that need the user: a run that the renderer executes, or a
 * permission Claude Code asks for. The tool waits on the promise; the
 * renderer answers over IPC. Emits 'request' with the ToolRequest and
 * 'withdrawn' when main settles one itself.
 */
export class ToolRequests extends EventEmitter {
  private pending = new Map<string, Pending>()
  private sweeper: ReturnType<typeof setInterval> | null

  constructor() {
    super()
    this.sweeper = setInterval(() => this.sweep(), SWEEP_INTERVAL_MS)
    this.sweeper.unref?.()
  }

  request(request: ToolRequest): Promise<ToolRequestOutcome> {
    return new Promise((resolve) => {
      this.pending.set(request.id, { request, resolve, createdAt: Date.now() })
      this.emit('request', request)
    })
  }

  resolveRun(id: string, result: ExecutionResult): boolean {
    return this.settle(id, { type: 'result', result })
  }

  answer(id: string, answer: ToolAnswer): boolean {
    switch (answer.behavior) {
      case 'allow':
        return this.settle(id, { type: 'allow', always: answer.always === true })
      case 'commit':
        return this.settle(id, { type: 'commit' })
      case 'stage':
        return this.settle(id, { type: 'stage' })
      case 'migration':
        return this.settle(id, { type: 'migration', answer: answer.answer })
      default:
        return this.settle(id, {
          type: 'deny',
          ...(answer.message ? { message: answer.message } : {})
        })
    }
  }

  /** Main settles one request itself; the renderer drops its card */
  withdraw(id: string, reason: string): boolean {
    return this.settle(id, { type: 'cancelled', reason })
  }

  rejectAll(conversationId: string, reason: string): void {
    for (const [id, pending] of this.pending) {
      if (pending.request.conversationId === conversationId) {
        this.settle(id, { type: 'cancelled', reason })
      }
    }
  }

  sweep(now = Date.now()): void {
    for (const [id, pending] of this.pending) {
      if (now - pending.createdAt > TOOL_REQUEST_TIMEOUT_MS) {
        this.settle(id, { type: 'cancelled', reason: 'timed out' })
      }
    }
  }

  stop(): void {
    if (this.sweeper) clearInterval(this.sweeper)
    this.sweeper = null
  }

  private settle(id: string, outcome: ToolRequestOutcome): boolean {
    const pending = this.pending.get(id)
    if (!pending) return false
    this.pending.delete(id)
    pending.resolve(outcome)
    if (outcome.type === 'cancelled') {
      const withdrawn: ToolRequestWithdrawn = {
        id,
        conversationId: pending.request.conversationId,
        reason: outcome.reason
      }
      this.emit('withdrawn', withdrawn)
    }
    return true
  }
}

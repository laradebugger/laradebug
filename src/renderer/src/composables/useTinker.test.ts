import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import { useTinker } from './useTinker'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHistoryStore } from '../stores/historyStore'

function result(partial: Partial<ExecutionResult>): ExecutionResult {
  return {
    runId: 'r1',
    source: { kind: 'user' },
    status: 'ok',
    resultMode: 'all',
    blocks: [{ kind: 'expression', index: 1, label: '1', line: 1, text: '1' }],
    exception: null,
    parseError: null,
    notices: [],
    sqlQueries: [],
    httpRequests: [],
    stderr: '',
    exitCode: 0,
    executionTime: 10,
    output: '1',
    ...partial
  }
}

describe('useTinker records history', () => {
  const added: unknown[] = []
  const executeCode = vi.fn()
  beforeEach(() => {
    setActivePinia(createPinia())
    added.length = 0
    window.electronAPI = new Proxy(
      {
        executeCode,
        addRunHistory: vi.fn(async (_id: string, e: unknown) => {
          added.push(e)
          return { id: 'h', timestamp: new Date().toISOString(), ...(e as object) }
        })
      },
      {
        get: (t, k) => (k in t ? t[k as keyof typeof t] : () => Promise.resolve({ success: true }))
      }
    ) as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'A', path: '/a' }] as never
    projects.activeProjectId = 'p1'
    const session = useSessionStore()
    session.setActiveProject('p1')
    session.updateCode('p1', '1;')
    session.setSessionId('p1', 's1')
    useHistoryStore()
  })

  async function runWith(r: ExecutionResult) {
    executeCode.mockResolvedValue(r)
    await useTinker().execute('p1')
  }

  it('saves a summary with an ok run', async () => {
    await runWith(result({ sqlQueries: [{ query: 'select 1', bindings: [], time: 2 }] }))
    expect(added).toHaveLength(1)
    expect((added[0] as { summary: unknown }).summary).toEqual({
      status: 'ok',
      results: 1,
      queries: 1,
      requests: 0,
      warnings: 0,
      ms: 10
    })
  })

  it('records a failed run with its error line, but not a cancelled one', async () => {
    await runWith(result({ status: 'error', stderr: 'PHP Fatal error: boom' }))
    expect((added[0] as { summary: { line: string } }).summary.line).toBe('PHP Fatal error: boom')
    await runWith(result({ status: 'cancelled' }))
    expect(added).toHaveLength(1)
  })
})

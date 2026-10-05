import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import { useTinker } from './useTinker'
import { useProjectStore } from '../stores/projectStore'
import { useSessionStore } from '../stores/sessionStore'
import { useHistoryStore } from '../stores/historyStore'
import { usePailStore } from '../stores/pailStore'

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

  it('runs given code with a snippet source instead of the session code', async () => {
    executeCode.mockResolvedValue(result({}))
    await useTinker().execute('p1', {
      code: "D::where('s', 'f');",
      source: { kind: 'snippet', name: 'Failed deployments', code: "D::where('s', 'f');" }
    })
    expect(executeCode.mock.calls.at(-1)?.[1]).toBe("D::where('s', 'f');")
    expect(useSessionStore().getSession('p1')?.result?.source).toEqual({
      kind: 'snippet',
      name: 'Failed deployments',
      code: "D::where('s', 'f');"
    })
  })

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

  it('a run that starts within the stop delay keeps pail alive for itself', async () => {
    vi.useFakeTimers()
    try {
      const pailStop = vi.fn(async () => ({ success: true }))
      ;(window.electronAPI as unknown as Record<string, unknown>).pailStop = pailStop
      usePailStore().setEnabled(true)
      await runWith(result({})) // run 1 ends and schedules its pail stop
      let finish!: (r: ExecutionResult) => void
      executeCode.mockReturnValueOnce(new Promise<ExecutionResult>((r) => (finish = r)))
      const second = useTinker().execute('p1') // run 2 starts pail again
      await vi.advanceTimersByTimeAsync(400) // run 1's stop would fire now
      expect(pailStop).not.toHaveBeenCalled()
      finish(result({}))
      await second
      await vi.advanceTimersByTimeAsync(400)
      expect(pailStop).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})

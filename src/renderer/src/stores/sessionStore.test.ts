import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSessionStore, errorResult } from './sessionStore'

describe('sessionStore results', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('stores a result and mirrors its plain text as output', () => {
    const store = useSessionStore()
    store.setActiveProject('p1')

    store.setResult('p1', {
      ...errorResult(''),
      status: 'ok',
      blocks: [{ kind: 'output', text: 'hello' }],
      output: 'hello'
    })

    expect(store.activeSession?.result?.status).toBe('ok')
    expect(store.activeSession?.output).toBe('hello')
  })

  it('clears the result and output together', () => {
    const store = useSessionStore()
    store.setActiveProject('p1')
    store.setResult('p1', { ...errorResult('x'), output: 'x' })

    store.setResult('p1', null)

    expect(store.activeSession?.result).toBeNull()
    expect(store.activeSession?.output).toBe('')
  })

  it('records when a run started and stops the clock when it ends', () => {
    const store = useSessionStore()
    store.setActiveProject('p1')

    store.setExecuting('p1', true)
    expect(store.activeSession?.startedAt).toBeTypeOf('number')

    store.setExecuting('p1', false)
    expect(store.activeSession?.startedAt).toBeNull()
  })

  it('clears the previous result when a new run starts', () => {
    const store = useSessionStore()
    store.setActiveProject('p1')
    store.setResult('p1', { ...errorResult('old failure'), output: 'old failure' })

    store.setExecuting('p1', true)

    expect(store.activeSession?.result).toBeNull()
    expect(store.activeSession?.output).toBe('')
  })

  it('builds an error result from a message', () => {
    const result = errorResult('spawn php ENOENT')

    expect(result.status).toBe('error')
    expect(result.stderr).toBe('spawn php ENOENT')
    expect(result.blocks).toEqual([])
    expect(result.output).toBe('spawn php ENOENT')
  })

  it('captures SQL by default and toggles it', () => {
    const store = useSessionStore()
    expect(store.getOrCreateSession('p1').captureSql).toBe(true)
    store.toggleCaptureSql('p1')
    expect(store.getOrCreateSession('p1').captureSql).toBe(false)
    store.setCaptureSql('p1', true)
    expect(store.getOrCreateSession('p1').captureSql).toBe(true)
  })

  it('keeps a run log of the last 20 results, newest last, and clears it with the session', () => {
    const store = useSessionStore()
    store.setActiveProject('p1')
    for (let i = 0; i < 22; i++) store.setResult('p1', { ...errorResult(`e${i}`), status: 'ok' })
    const log = store.getSession('p1')!.runLog
    expect(log).toHaveLength(20)
    expect(log[19].stderr).toBe('e21')
    expect(log[0].stderr).toBe('e2')
    expect(new Set(log.map((r) => r.runId)).size).toBe(20)
    store.setResult('p1', null)
    expect(store.getSession('p1')!.runLog).toHaveLength(20)
    store.clearSession('p1')
    expect(store.getSession('p1')!.runLog).toHaveLength(0)
  })
})

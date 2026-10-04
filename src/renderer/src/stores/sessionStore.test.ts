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
})

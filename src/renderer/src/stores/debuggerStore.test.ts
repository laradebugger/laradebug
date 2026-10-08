import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDebuggerStore, type DebuggerEvent } from './debuggerStore'
import { useNoticeStore } from './noticeStore'
import { usePailStore } from './pailStore'

const ev = (id: string, type: string, content: unknown = 'x'): DebuggerEvent => ({
  id,
  timestamp: new Date().toISOString(),
  type,
  content
})

describe('debuggerStore: commands from ray and LaraDumps', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('clear_all empties the panel and is not listed', () => {
    const store = useDebuggerStore()
    store.addEvent(ev('a', 'log'))
    store.addEvent(ev('b', 'log'))
    store.addEvent(ev('c', 'clear_all', null))
    store.addEvent(ev('d', 'log'))
    expect(store.events.map((e) => e.id)).toEqual(['d'])
  })

  it('remove drops the dumps with its id and is not listed', () => {
    const store = useDebuggerStore()
    store.addEvent(ev('a', 'log'))
    store.addEvent(ev('b', 'log'))
    store.addEvent(ev('a', 'remove', null))
    expect(store.events.map((e) => e.id)).toEqual(['b'])
  })

  it('notify becomes a notice in the Dumps scope and is not listed', () => {
    const store = useDebuggerStore()
    store.addEvent(ev('a', 'notify', 'Deploy finished'))
    expect(store.events).toHaveLength(0)
    expect(useNoticeStore().notices).toEqual([
      expect.objectContaining({ kind: 'info', message: 'Deploy finished', scope: 'dumps' })
    ])
  })

  it('a separator is listed, as a divider row', () => {
    const store = useDebuggerStore()
    store.addEvent(ev('a', 'separator', 'screen two'))
    expect(store.events.map((e) => [e.type, e.content])).toEqual([['separator', 'screen two']])
  })

  it('queries from ray() / ds() go to the queries list, not the dumps; cleared with them', () => {
    const store = useDebuggerStore()
    store.addEvent({ ...ev('q', 'executed_query', { sql: 'select 1', time: 1 }), source: 'ray' })
    expect(store.events).toHaveLength(0)
    expect(store.queries.map((q) => q.query)).toEqual(['select 1'])
    store.clearEvents()
    expect(store.queries).toEqual([])
  })

  it('logs from ray() / ds() go to the Logs panel, not the dumps', () => {
    const store = useDebuggerStore()
    store.addEvent({
      ...ev('l', 'log_application', { message: 'Card declined', level: 'error' }),
      source: 'laradumps'
    })
    expect(store.events).toHaveLength(0)
    expect(usePailStore().logs).toEqual([
      expect.objectContaining({ message: 'Card declined', level: 'error', reporter: 'laradumps' })
    ])
  })
})

describe('pailStore: one log, two reporters', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('a log whose message arrived in the last 5 s (Pail and ray() both report it) is added once', () => {
    const pail = usePailStore()
    const log = (message: string, source?: 'ray') => ({
      id: Math.random().toString(),
      timestamp: '',
      level: 'info' as const,
      message,
      raw: message,
      ...(source ? { reporter: source } : {})
    })
    pail.addLog(log('Synced 42', 'ray'))
    pail.addLog(log('Synced 42'))
    pail.addLog(log('Other'))
    expect(pail.logs.map((l) => l.message)).toEqual(['Synced 42', 'Other'])
  })

  it('the same message from one reporter twice is two logs', () => {
    const pail = usePailStore()
    const log = { id: '1', timestamp: '', level: 'info' as const, message: 'tick', raw: 'tick' }
    pail.addLog(log)
    pail.addLog({ ...log, id: '2' })
    expect(pail.logs).toHaveLength(2)
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDebuggerStore, type DebuggerEvent } from './debuggerStore'
import { useNoticeStore } from './noticeStore'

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
})

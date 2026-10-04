import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import RequestsPanel from './RequestsPanel.vue'
import { useHttpStore } from '../../stores/httpStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore, errorResult } from '../../stores/sessionStore'

const request = (id: string, origin?: { line: number; block: number | null }) => ({
  id,
  timestamp: 't',
  method: 'GET' as const,
  url: 'https://api.example.com/users/1',
  requestHeaders: {},
  requestBody: null,
  statusCode: 200,
  responseHeaders: {},
  responseBody: '{}',
  duration: 53,
  error: null,
  origin
})

describe('RequestsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
    const a = request('a', { line: 9, block: 3 })
    useHttpStore().addRequests([a, request('b')])
    // 'a' was made by the current run; 'b' is left over from an earlier one
    const session = useSessionStore()
    session.setActiveProject('p1')
    session.setResult('p1', { ...errorResult(''), status: 'ok', httpRequests: [a] })
  })

  it('shows the origin chip on a row and the last request in its strip line', () => {
    const w = mount(RequestsPanel)
    const rows = w.findAll('[data-test="request-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('#3')
    expect(rows[1].find('[data-test="trace-chip"]').exists()).toBe(false)
    useMosaicStore().setCollapsed('p1', 'requests', true)
    const collapsed = mount(RequestsPanel)
    expect(collapsed.get('[data-test="panel-header"]').text()).toContain(
      '200 GET api.example.com/users/1'
    )
  })

  it('shows a request on two lines: method, status, time, chip and size, then the url', () => {
    const w = mount(RequestsPanel)
    const row = w.findAll('[data-test="request-row"]')[0]
    const line = row.get('[data-test="request-line"]')
    expect(line.findAll('span').map((s) => s.text())).toEqual(['GET', '200', '53 ms', '2 B'])
    expect(line.get('[data-test="trace-chip"]').text()).toBe('#3')
    expect(row.get('[data-test="request-url"]').text()).toBe('api.example.com/users/1')
  })

  it('marks the traced row', async () => {
    const w = mount(RequestsPanel)
    useMosaicStore().follow({ kind: 'requests', line: 9, block: 3 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="request-row"]')[0].classes()).toContain('trace-hit')
  })

  it('is off with a switch that turns HTTP capture back on', async () => {
    useHttpStore().setEnabled(false)
    const w = mount(RequestsPanel)
    expect(w.text()).toContain('not captured this run')
    expect(w.findAll('[data-test="request-row"]')).toHaveLength(0)
    await w.get('[data-test="capture-switch"]').trigger('change')
    expect(useHttpStore().isEnabled).toBe(true)
  })

  it('traces, lights and chips only the requests of the current run', async () => {
    // the store still holds 'a' and 'b' from before; the current run made only 'c'
    const current = request('c', { line: 9, block: 3 })
    useHttpStore().addRequests([current])
    useSessionStore().setResult('p1', { ...errorResult(''), status: 'ok', httpRequests: [current] })
    const w = mount(RequestsPanel)
    const rows = w.findAll('[data-test="request-row"]')
    expect(rows).toHaveLength(3)
    expect(rows[0].find('[data-test="trace-chip"]').exists()).toBe(false)
    expect(rows[2].get('[data-test="trace-chip"]').text()).toBe('#3')
    useMosaicStore().follow({ kind: 'requests', line: 9, block: 3 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(rows[0].classes()).not.toContain('trace-hit')
    expect(rows[2].classes()).toContain('trace-hit')
  })
})

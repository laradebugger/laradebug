import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import RequestsPanel from './RequestsPanel.vue'
import { useHttpStore } from '../../stores/httpStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore, errorResult } from '../../stores/sessionStore'
import { useNoticeStore } from '../../stores/noticeStore'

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

  it('opens a request to the board view: the request line, headers left, the body right with JSON · Raw · Copy', async () => {
    useHttpStore().clearRequests()
    useHttpStore().addRequests([
      {
        ...request('j'),
        requestHeaders: { Accept: 'application/json' },
        responseHeaders: { 'Content-Type': 'application/json; charset=utf-8' },
        responseBody: '{"id": 1, "name": "Leanne"}'
      } as never
    ])
    const w = mount(RequestsPanel)
    await w.get('[data-test="request-row"] > div').trigger('click')
    const open = w.get('[data-test="request-open"]')
    const line = open.get('[data-test="open-line"]').text().replace(/\s+/g, ' ')
    expect(line).toContain('200')
    expect(line).toContain('GET')
    expect(line).toContain('https://api.example.com/users/1')
    expect(line).toContain('53 ms · 27 B · application/json')
    expect(open.get('[data-test="open-headers"]').text()).toContain('Request headers')
    expect(open.get('[data-test="open-headers"]').text()).toContain('Accept: application/json')
    expect(open.get('[data-test="open-headers"]').text()).toContain('Response headers')
    const body = open.get('[data-test="open-body"]')
    expect(body.get('[data-test="body-json"]').attributes('aria-pressed')).toBe('true')
    // a toggle: the chosen view is drawn as on
    expect(body.get('[data-test="body-json"]').classes()).toContain('btn-toggle')
    expect(body.html()).toContain('theme-hl-key') // a key
    expect(body.text()).toContain('"name": "Leanne"')
    await body.get('[data-test="body-raw"]').trigger('click')
    expect(body.text()).toContain('{"id": 1, "name": "Leanne"}')
  })

  it('shows a non-JSON body as raw, with no JSON tab', async () => {
    useHttpStore().clearRequests()
    useHttpStore().addRequests([
      {
        ...request('t'),
        responseHeaders: { 'Content-Type': 'text/plain' },
        responseBody: 'hello'
      } as never
    ])
    const w = mount(RequestsPanel)
    await w.get('[data-test="request-row"] > div').trigger('click')
    const body = w.get('[data-test="open-body"]')
    expect(body.find('[data-test="body-json"]').exists()).toBe(false)
    expect(body.text()).toContain('hello')
  })

  it('watches the list for its width once it exists, so a panel that starts empty still stacks', async () => {
    const observed: Element[] = []
    class FakeResizeObserver {
      observe(el: Element) {
        observed.push(el)
      }
      unobserve() {}
      disconnect() {}
    }
    const previous = globalThis.ResizeObserver
    globalThis.ResizeObserver = FakeResizeObserver as never
    try {
      useHttpStore().clearRequests()
      useSessionStore().setResult('p1', { ...errorResult(''), status: 'ok', httpRequests: [] })
      const w = mount(RequestsPanel)
      expect(observed).toHaveLength(0) // the empty panel is a strip: nothing to observe yet
      useHttpStore().addRequests([request('x')])
      await nextTick()
      await nextTick()
      expect(observed).toHaveLength(1)
      w.unmount()
    } finally {
      globalThis.ResizeObserver = previous
    }
  })

  it('says a cut body is only its first part — on the line and when copied — and offers no JSON view of it', async () => {
    const written: string[] = []
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (t: string) => void written.push(t) },
      configurable: true
    })
    useHttpStore().clearRequests()
    useHttpStore().addRequests([
      {
        ...request('c'),
        responseHeaders: { 'Content-Type': 'application/json' },
        responseBody: '{"items": [',
        responseBodySize: 2_400_000
      } as never
    ])
    const w = mount(RequestsPanel)
    await w.get('[data-test="request-row"] > div').trigger('click')
    const open = w.get('[data-test="request-open"]')
    expect(open.get('[data-test="open-line"]').text().replace(/\s+/g, ' ')).toContain(
      'first 11 B of 2.3 MB'
    )
    const body = open.get('[data-test="open-body"]')
    expect(body.find('[data-test="body-json"]').exists()).toBe(false)
    await body.get('[data-test="body-copy"]').trigger('click')
    await flushPromises()
    expect(written).toEqual(['{"items": ['])
    const notice = useNoticeStore().notices.find((n) => n.scope === 'requests')!
    expect(notice.message).toBe('Copied the first 11 B of 2.3 MB — the rest was not captured')
    w.unmount()
  })

  it('reports a copy the clipboard refused', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async () => Promise.reject(new Error('denied')) },
      configurable: true
    })
    const w = mount(RequestsPanel)
    await w.get('[data-test="request-row"] > div').trigger('click')
    await w.get('[data-test="body-copy"]').trigger('click')
    await flushPromises()
    const notice = useNoticeStore().notices.find((n) => n.scope === 'requests')!
    expect(notice.kind).toBe('error')
    expect(notice.message).toContain('denied')
    w.unmount()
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
  it('gives a row an Ask that attaches the request as a sticky chip', async () => {
    const w = mount(RequestsPanel)
    const row = w.findAll('[data-test="request-row"]')[0]
    await row.get('[data-test="ask"]').trigger('click')
    const ai = useAIStore()
    expect(ai.sticky[0].attachment).toMatchObject({ kind: 'request', request: { id: 'a' } })
    expect(ai.showPanel).toBe(true)
    expect(w.find('[data-test="request-open"]').exists()).toBe(false)
  })
})

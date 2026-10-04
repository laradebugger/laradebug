import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { HttpRequest } from '@shared/types'
import RequestView from './RequestView.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'

function request(over: Partial<HttpRequest> = {}): HttpRequest {
  return {
    id: 'r',
    timestamp: '2026-10-04T10:00:00Z',
    method: 'GET',
    url: 'https://api.test/posts/1',
    requestHeaders: { Authorization: 'Bearer secret-token', Accept: 'application/json' },
    requestBody: null,
    statusCode: 200,
    responseHeaders: { 'content-type': 'application/json' },
    responseBody: '{"id":1,"title":"hi"}',
    duration: 53,
    error: null,
    timing: { dns: 4, connect: 11, tls: 0, wait: 36, download: 2 },
    ...over
  }
}

describe('RequestView', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('redacts Authorization on screen, shows timing bars and the body as a tree', () => {
    const w = mount(RequestView, { props: { request: request() } })
    expect(w.text()).toContain('•••••••• redacted')
    expect(w.text()).not.toContain('secret-token')
    expect(w.findAll('[data-test="timing-bar"]')).toHaveLength(5)
    expect(w.text()).toContain('title')
    expect(w.text()).toContain('"hi"')
  })

  it('says where the request was called from and lists the query string', () => {
    const w = mount(RequestView, {
      props: {
        request: request({
          url: 'https://api.test/posts?page=2&sort=desc',
          origin: { line: 9, block: 3 }
        })
      }
    })
    expect(w.get('[data-test="called-from"]').text()).toContain('your code:9')
    expect(w.get('[data-test="called-from"]').text()).toContain('#3')
    expect(w.get('[data-test="query-params"]').text()).toContain('page 2')
    expect(w.get('[data-test="query-params"]').text()).toContain('sort desc')
    const plain = mount(RequestView, { props: { request: request() } })
    expect(plain.find('[data-test="called-from"]').exists()).toBe(false)
    expect(plain.get('[data-test="query-params"]').text()).toContain('none')
  })

  it('finds text in the body: marks the matches in the pretty view and counts them', async () => {
    const w = mount(RequestView, { props: { request: request() } })
    await w.get('[data-test="find-in-body"]').setValue('hi')
    expect(w.get('[data-test="find-count"]').text()).toBe('1 match')
    expect(w.findAll('mark')).toHaveLength(1)
    expect(w.get('mark').text()).toBe('hi')
    expect(w.get('mark').element.closest('span')?.className).toContain('text-emerald-400') // still coloured
    await w.get('[data-test="find-in-body"]').setValue('zzz')
    expect(w.get('[data-test="find-count"]').text()).toBe('no match')
  })

  it('unwraps array-valued headers, as Laravel reports them', () => {
    const w = mount(RequestView, {
      props: {
        request: request({
          requestHeaders: { Accept: ['application/json'] as unknown as string },
          responseHeaders: { 'content-type': ['application/json'] as unknown as string }
        })
      }
    })
    expect(w.text()).toContain('Response · application/json')
    expect(w.text()).not.toContain('[')
  })

  it('shows only the duration without timing and notes a cut body', () => {
    const w = mount(RequestView, {
      props: {
        request: request({
          timing: null,
          responseBodySize: 20 * 1024 * 1024,
          responseBody: 'x'.repeat(100)
        })
      }
    })
    expect(w.findAll('[data-test="timing-bar"]')).toHaveLength(0)
    expect(w.text()).toContain('53 ms')
    expect(w.text()).toContain('first 100 B of 20.0 MB')
  })

  it('replay writes the call into the editor and runs it', async () => {
    const session = useSessionStore()
    session.updateCode('p1', '')
    const w = mount(RequestView, { props: { request: request() } })
    await w.get('[data-test="replay"]').trigger('click')
    await flushPromises()
    expect(session.getSession('p1')?.code).toContain("send('GET', 'https://api.test/posts/1')")
  })

  it('shows the response headers', () => {
    const w = mount(RequestView, {
      props: {
        request: request({
          responseHeaders: { 'content-type': 'application/json', 'x-request-id': 'abc' }
        })
      }
    })
    expect(w.text()).toContain('x-request-id')
    expect(w.text()).toContain('abc')
  })

  it('refuses to replay or copy a request whose body was cut, and says so', () => {
    const w = mount(RequestView, {
      props: {
        request: request({
          method: 'POST',
          requestBody: 'x'.repeat(100),
          requestBodySize: 3 * 1024 * 1024
        })
      }
    })
    expect(w.text()).toContain('first 100 B of 3.0 MB')
    expect(w.get('[data-test="replay"]').attributes('disabled')).toBeDefined()
    expect(w.get('[data-test="copy-curl"]').attributes('disabled')).toBeDefined()
  })

  it('bounds the response body tree by the capture limits', () => {
    const big = JSON.stringify(Array.from({ length: 500 }, (_, i) => i))
    const w = mount(RequestView, { props: { request: request({ responseBody: big }) } })
    expect(w.findAll('[data-test="toggle"]').length).toBeLessThan(5)
    expect(w.text()).toContain('200 of 500')
  })
})

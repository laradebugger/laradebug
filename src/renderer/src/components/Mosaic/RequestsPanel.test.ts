import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import RequestsPanel from './RequestsPanel.vue'
import { useHttpStore } from '../../stores/httpStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'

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
    useHttpStore().addRequests([request('a', { line: 9, block: 3 }), request('b')])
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
})

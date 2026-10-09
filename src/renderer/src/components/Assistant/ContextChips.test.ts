import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ContextChips from './ContextChips.vue'
import { useAIStore } from '../../stores/aiStore'
import { useSessionStore, errorResult } from '../../stores/sessionStore'
import { useProjectStore } from '../../stores/projectStore'
import { useHttpStore } from '../../stores/httpStore'

describe('ContextChips', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    window.electronAPI = new Proxy(
      {},
      { get: (_t, k: string) => (k.startsWith('on') ? () => () => {} : vi.fn(async () => null)) }
    ) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    const s = useSessionStore()
    s.setActiveProject('p1')
    s.updateCode('p1', '$a = 1;')
    s.setResult('p1', { ...errorResult(''), status: 'ok' })
    useAIStore().newConversation()
  })

  it('shows the automatic chips with × that dismisses for this message', async () => {
    const w = mount(ContextChips, { attachTo: '#app' })
    expect(w.findAll('[data-test="chip"]').map((c) => c.attributes('data-chip-id'))).toEqual([
      'code',
      'runs'
    ])
    await w.get('[data-chip-id="code"] [data-test="chip-remove"]').trigger('click')
    expect(w.findAll('[data-test="chip"]').map((c) => c.attributes('data-chip-id'))).toEqual([
      'runs'
    ])
    expect(useAIStore().dismissed).toEqual(['code'])
  })

  it('offers all / latest / none on the Runs chip', async () => {
    const w = mount(ContextChips, { attachTo: '#app' })
    await w.get('[data-chip-id="runs"] button').trigger('click')
    await w.vm.$nextTick()
    document.querySelector<HTMLButtonElement>('#overlays [data-test="runs-none"]')!.click()
    await w.vm.$nextTick()
    expect(useAIStore().runsChoice).toBe('none')
    expect(w.findAll('[data-chip-id="runs"]')).toHaveLength(0)
  })

  it('attaches a request from the + menu as a sticky chip', async () => {
    useHttpStore().addRequests([
      {
        id: 'r1',
        timestamp: 't',
        method: 'GET',
        url: 'https://x/y',
        requestHeaders: {},
        requestBody: null,
        statusCode: 200,
        responseHeaders: {},
        responseBody: null,
        duration: 1,
        error: null
      }
    ])
    const w = mount(ContextChips, { attachTo: '#app' })
    await w.get('[data-test="attach"]').trigger('click')
    await w.vm.$nextTick()
    document.querySelector<HTMLButtonElement>('#overlays [data-test="attach-request-r1"]')!.click()
    await w.vm.$nextTick()
    expect(useAIStore().sticky.map((c) => c.id)).toEqual(['request:r1'])
    expect(w.get('[data-chip-id="request:r1"]').text()).toContain('GET x/y')
  })

  it('says in the Runs chip when a choice other than the default is in force', async () => {
    const w = mount(ContextChips, { attachTo: '#app' })
    expect(w.get('[data-chip-id="runs"]').text()).not.toContain('all in full')
    await w.get('[data-chip-id="runs"] button').trigger('click')
    await w.vm.$nextTick()
    document.querySelector<HTMLButtonElement>('#overlays [data-test="runs-all"]')!.click()
    await w.vm.$nextTick()
    expect(w.get('[data-chip-id="runs"]').text()).toContain('all in full')
  })

  it('an image chip shows its thumbnail', async () => {
    useAIStore().attachFocus({
      kind: 'image' as const,
      name: 'shot.png',
      mediaType: 'image/png' as const,
      bytes: 2048,
      data: 'iVBORw0KGgo='
    })
    const w = mount(ContextChips, { attachTo: '#app' })
    await w.vm.$nextTick()
    const img = w.get('[data-test="chip-thumb"]')
    expect(img.attributes('src')).toBe('data:image/png;base64,iVBORw0KGgo=')
    w.unmount()
  })
})

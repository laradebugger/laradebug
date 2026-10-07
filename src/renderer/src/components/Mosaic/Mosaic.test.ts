import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import Mosaic from './Mosaic.vue'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'
import { useHttpStore } from '../../stores/httpStore'
import { useSettingsStore } from '../../stores/settingsStore'

let widthCallback: ((w: number) => void) | null = null
class FakeResizeObserver {
  constructor(cb: ResizeObserverCallback) {
    widthCallback = (w) => cb([{ contentRect: { width: w } } as ResizeObserverEntry], this as never)
  }
  observe() {}
  disconnect() {}
  unobserve() {}
}

describe('Mosaic', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {
      saveLayout: async () => {},
      getLayout: async () => null,
      updateSettings: async () => ({})
    } as never
    ;(globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = FakeResizeObserver
    useProjectStore().activeProjectId = 'p1'
    // the layout tests below see the column; the hidden column has its own tests
    useSettingsStore().settings.hideEmptyCaptures = false
    widthCallback = null
  })
  const mountIt = () =>
    mount(Mosaic, { props: { result: null, isExecuting: false, startedAt: null } })

  it('renders five panels in order, two columns at 900 px and one at 500 px', async () => {
    const w = mountIt()
    widthCallback!(900)
    await w.vm.$nextTick()
    expect(w.get('[data-test="mosaic"]').attributes('data-columns')).toBe('2')
    expect(w.find('[data-test="split-handle"]').exists()).toBe(true)
    const titles = w.findAll('[data-test="panel-header"]').map((h) => h.find('span').text())
    expect(titles).toEqual(['Output', 'Queries', 'Requests', 'Logs', 'Dumps'])
    widthCallback!(500)
    await w.vm.$nextTick()
    expect(w.get('[data-test="mosaic"]').attributes('data-columns')).toBe('1')
    expect(w.find('[data-test="split-handle"]').exists()).toBe(false)
  })

  it('places a handle only between two open stack panels', async () => {
    useHttpStore().addRequests([
      {
        id: 'a',
        timestamp: 't',
        method: 'GET',
        url: 'http://x',
        requestHeaders: {},
        requestBody: null,
        statusCode: 200,
        responseHeaders: {},
        responseBody: null,
        duration: 1,
        error: null
      }
    ])
    const w = mountIt()
    widthCallback!(900)
    await w.vm.$nextTick()
    // queries is empty, requests open, logs empty, dumps off → no pair of open neighbours
    expect(w.findAll('[data-test^="stack-handle-"]')).toHaveLength(0)
  })

  it('expanding a panel makes one column and strips of the others; restore brings two back', async () => {
    const w = mountIt()
    widthCallback!(900)
    await w.vm.$nextTick()
    useMosaicStore().expand('logs')
    await w.vm.$nextTick()
    expect(w.get('[data-test="mosaic"]').attributes('data-columns')).toBe('1')
    expect(useMosaicStore().states.output).toBe('strip')
    useMosaicStore().restore()
    await w.vm.$nextTick()
    expect(w.get('[data-test="mosaic"]').attributes('data-columns')).toBe('2')
  })

  it('clamps the split to the pixel minimums', async () => {
    const w = mountIt()
    widthCallback!(600)
    await w.vm.$nextTick()
    const handle = w.get('[data-test="split-handle"]')
    w.get('[data-test="mosaic"]').element.getBoundingClientRect = () =>
      ({ left: 0, width: 600, right: 600 }) as DOMRect
    await handle.trigger('mousedown', { clientX: 360 })
    document.dispatchEvent(new MouseEvent('mousemove', { clientX: 50 }))
    document.dispatchEvent(new MouseEvent('mouseup'))
    // 280 px minimum for Output out of 600 → 46.67 %
    expect(useMosaicStore().layout('p1').split).toBeCloseTo(46.67, 1)
  })

  it('does not switch a capture on when a trace targets an off panel', async () => {
    const w = mountIt()
    widthCallback!(900)
    await w.vm.$nextTick()
    useHttpStore().setEnabled(false)
    await w.vm.$nextTick()
    useMosaicStore().follow({ kind: 'requests', line: 1, block: 1 })
    await w.vm.$nextTick()
    expect(useHttpStore().isEnabled).toBe(false)
    expect(useMosaicStore().states.requests).toBe('off')
  })

  it('clears a stale expanded panel on project switch', async () => {
    const w = mountIt()
    useMosaicStore().expand('logs')
    useProjectStore().activeProjectId = 'p2'
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(useMosaicStore().expanded).toBeNull()
  })

  it('clamps a stored split at render when the mosaic is narrower than it was', async () => {
    useMosaicStore().setSplit('p1', 80)
    const w = mountIt()
    widthCallback!(600)
    await w.vm.$nextTick()
    // 80 % of 600 leaves 120 px for the stack; the stack keeps its 240 px minimum → Output gets 60 %
    expect(w.get('[data-test="output-column"]').attributes('style')).toContain('width: 60%')
  })

  it('gives its handles the same wide hover glow as the code handle', async () => {
    useHttpStore().addRequests([
      {
        id: 'a',
        timestamp: 't',
        method: 'GET',
        url: 'http://x',
        requestHeaders: {},
        requestBody: null,
        statusCode: 200,
        responseHeaders: {},
        responseBody: null,
        duration: 1,
        error: null
      }
    ])
    const w = mountIt()
    widthCallback!(900)
    await w.vm.$nextTick()
    const handle = w.get('[data-test="split-handle"]')
    expect(handle.classes()).toContain('group')
    expect(handle.find('[data-test="handle-glow"]').exists()).toBe(true)
  })

  describe('the capture column, hidden until something is captured', () => {
    const stack = (w: ReturnType<typeof mountIt>) =>
      w.get('[data-test="stack"]').element as HTMLElement
    beforeEach(() => {
      useSettingsStore().settings.hideEmptyCaptures = true
    })

    it('is hidden while nothing is captured: Output takes the width and the handle goes', async () => {
      const w = mountIt()
      widthCallback!(900)
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('none')
      expect(w.find('[data-test="split-handle"]').exists()).toBe(false)
      const output = w.get('[data-test="output-column"]').element as HTMLElement
      expect(output.style.width).toBe('100%')
      widthCallback!(500) // one column: Output still fills the height
      await w.vm.$nextTick()
      expect(output.style.flex).toBe('1 1 0px')
      expect(stack(w).style.display).toBe('none')
      // the panels stay mounted so they can report rows
      expect(w.findAll('[data-test="panel-header"]')).toHaveLength(5)
    })

    it('appears when a panel gets rows, and stays after a run that captures nothing', async () => {
      const w = mountIt()
      widthCallback!(900)
      await w.vm.$nextTick()
      const mosaic = useMosaicStore()
      mosaic.reportState('queries', 'open')
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('')
      expect(w.find('[data-test="split-handle"]').exists()).toBe(true)
      mosaic.reportState('queries', 'empty')
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('')
      mosaic.forgetCaptures()
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('none')
    })

    it('with the setting off the column is always there', async () => {
      useSettingsStore().settings.hideEmptyCaptures = false
      const w = mountIt()
      widthCallback!(900)
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('')
    })

    it('is on for an install that never stored the setting', async () => {
      delete (useSettingsStore().settings as { hideEmptyCaptures?: boolean }).hideEmptyCaptures
      const w = mountIt()
      widthCallback!(900)
      await w.vm.$nextTick()
      expect(stack(w).style.display).toBe('none')
    })
  })
})

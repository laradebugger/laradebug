import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import MosaicPanel from './MosaicPanel.vue'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useProjectStore } from '../../stores/projectStore'

function mountPanel(props: Record<string, unknown>, slots: Record<string, string> = {}) {
  return mount(MosaicPanel, {
    props: { id: 'queries', title: 'Queries', count: 2, ...props },
    slots: {
      default: '<div data-test="body">rows</div>',
      tools: '<button data-test="tool">t</button>',
      ...slots
    }
  })
}

describe('MosaicPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('open: title, count, tools, body, Collapse and Expand across', () => {
    const w = mountPanel({})
    expect(w.get('[data-test="panel-header"]').text()).toContain('Queries')
    expect(w.get('[data-test="panel-header"]').text()).toContain('2')
    expect(w.find('[data-test="tool"]').exists()).toBe(true)
    expect(w.find('[data-test="body"]').exists()).toBe(true)
    expect(w.find('[data-test="collapse"]').exists()).toBe(true)
    expect(w.find('[data-test="expand-across"]').exists()).toBe(true)
    expect(useMosaicStore().states.queries).toBe('open')
  })

  it('collapsed: the last line and Expand, no body, no tools', async () => {
    useMosaicStore().setCollapsed('p1', 'queries', true)
    const w = mountPanel({ lastLine: '1.1 ms select count(*)' })
    expect(w.text()).toContain('1.1 ms select count(*)')
    expect(w.find('[data-test="body"]').exists()).toBe(false)
    expect(w.find('[data-test="tool"]').exists()).toBe(false)
    await w.get('[data-test="expand"]').trigger('click')
    expect(useMosaicStore().layout('p1').collapsed.queries).toBe(false)
  })

  it('empty: the hint, no chevron', () => {
    const w = mountPanel({ count: 0, emptyHint: 'listening on 23517 · 9191' })
    expect(w.text()).toContain('listening on 23517 · 9191')
    expect(w.find('[data-test="expand"]').exists()).toBe(false)
    expect(w.find('[data-test="collapse"]').exists()).toBe(false)
  })

  it('off: struck title, the note and a switch that emits', async () => {
    const w = mountPanel({ off: true })
    expect(w.text()).toContain('not captured this run')
    expect(w.find('[data-test="body"]').exists()).toBe(false)
    await w.get('[data-test="capture-switch"]').trigger('change')
    expect(w.emitted('toggleCapture')).toHaveLength(1)
  })

  it('expanded: Restore in place of Expand across; strips elsewhere', () => {
    useMosaicStore().expand('queries')
    const w = mountPanel({})
    expect(w.find('[data-test="restore"]').exists()).toBe(true)
    expect(w.find('[data-test="expand-across"]').exists()).toBe(false)
    const other = mount(MosaicPanel, {
      props: { id: 'logs', title: 'Logs', count: 3, lastLine: 'WARN x' },
      slots: { default: '<div data-test="body"/>' }
    })
    expect(other.find('[data-test="body"]').exists()).toBe(false)
    expect(other.text()).toContain('WARN x')
    expect(useMosaicStore().states.logs).toBe('strip')
  })
})

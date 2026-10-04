import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import TraceChip from './TraceChip.vue'
import { useMosaicStore } from '../../stores/mosaicStore'

describe('TraceChip', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('reads #N for a result and line N otherwise, nothing without an origin', () => {
    expect(mount(TraceChip, { props: { origin: { line: 3, block: 2 } } }).text()).toBe('#2')
    expect(mount(TraceChip, { props: { origin: { line: 7, block: null } } }).text()).toBe('line 7')
    expect(
      mount(TraceChip, { props: { origin: undefined } })
        .find('[data-test="trace-chip"]')
        .exists()
    ).toBe(false)
  })

  it('follows the block or the line on click', async () => {
    const store = useMosaicStore()
    await mount(TraceChip, { props: { origin: { line: 3, block: 2 } } })
      .get('button')
      .trigger('click')
    expect(store.trace?.target).toEqual({ kind: 'block', index: 2 })
    await mount(TraceChip, { props: { origin: { line: 7, block: null } } })
      .get('button')
      .trigger('click')
    expect(store.trace?.target).toEqual({ kind: 'line', line: 7 })
  })

  it('sets the hover while pointed at and clears the hover when the pointer leaves', async () => {
    const store = useMosaicStore()
    const w = mount(TraceChip, { props: { origin: { line: 3, block: 2 } } })
    await w.get('button').trigger('mouseenter')
    expect(store.hover).toEqual({ line: 3, block: 2 })
    expect(w.get('button').classes()).toContain('trace-hit')
    await w.get('button').trigger('mouseleave')
    expect(store.hover).toBeNull()
    expect(w.get('button').classes()).not.toContain('trace-hit')
  })
})

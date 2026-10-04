import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ValueNode } from '@shared/types'
import DetailValue from './DetailValue.vue'

const int = (v: number): ValueNode => ({ t: 'int', v })
const row = (a: number): ValueNode => ({
  t: 'array',
  list: false,
  count: 1,
  items: [{ k: 'a', v: int(a) }]
})

describe('DetailValue', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
  })

  it('opens a list of rows as a table, switches to tree, json and php', async () => {
    const node: ValueNode = {
      t: 'array',
      list: true,
      count: 2,
      items: [
        { k: 0, v: row(1) },
        { k: 1, v: row(2) }
      ]
    }
    const w = mount(DetailValue, { props: { node, text: 'array:2 [ … ]' } })
    expect(w.get('[data-test="view-table"]').attributes('aria-pressed')).toBe('true')
    expect(w.findAll('tbody tr')).toHaveLength(2)
    await w.get('[data-test="view-tree"]').trigger('click')
    expect(w.text()).toContain('array (2)')
    await w.get('[data-test="view-json"]').trigger('click')
    expect(w.get('pre').text()).toContain('"a": 1')
    await w.get('[data-test="view-php"]').trigger('click')
    expect(w.get('pre').text()).toContain('array:2')
    w.unmount()
  })

  it('colours the json and the php text', async () => {
    const node: ValueNode = { t: 'array', list: false, count: 1, items: [{ k: 'a', v: int(1) }] }
    const w = mount(DetailValue, { props: { node, text: "array (\n  'a' => 1,\n)" } })
    await w.get('[data-test="view-json"]').trigger('click')
    expect(w.get('pre').html()).toContain('<span class="text-orange-400">"a"</span>')
    await w.get('[data-test="view-php"]').trigger('click')
    expect(w.get('pre').html()).toContain('<span class="text-amber-400">\'a\'</span>')
    w.unmount()
  })

  it('shows the bound in the footer with a link to the capture settings', () => {
    const node: ValueNode = {
      t: 'array',
      list: true,
      count: 1284,
      cut: true,
      items: [{ k: 0, v: int(1) }]
    }
    const w = mount(DetailValue, { props: { node, text: '' } })
    expect(w.get('[data-test="bound"]').text()).toContain('1 of 1,284 items captured')
    expect(w.get('[data-test="bound"] button').text()).toContain('Capture settings')
    w.unmount()
  })

  it('expands tree nodes lazily', async () => {
    const node: ValueNode = { t: 'array', list: true, count: 1, items: [{ k: 0, v: row(7) }] }
    const w = mount(DetailValue, { props: { node, text: '' } })
    await w.get('[data-test="view-tree"]').trigger('click')
    expect(w.text()).not.toContain('7')
    // the root is open already; the second toggle is the child row's
    await w.findAll('[data-test="toggle"]')[1].trigger('click')
    expect(w.text()).toContain('a')
    expect(w.text()).toContain('7')
    w.unmount()
  })
})

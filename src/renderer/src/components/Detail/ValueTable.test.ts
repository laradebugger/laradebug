import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import type { ValueNode } from '@shared/types'
import ValueTable from './ValueTable.vue'

const str = (v: string): ValueNode => ({ t: 'string', v, len: v.length })
const int = (v: number): ValueNode => ({ t: 'int', v })
const row = (id: number, name: string, email: string): ValueNode => ({
  t: 'array',
  list: false,
  count: 3,
  items: [
    { k: 'id', v: int(id) },
    { k: 'name', v: str(name) },
    { k: 'email', v: str(email) }
  ]
})
const list: ValueNode = {
  t: 'array',
  list: true,
  count: 3,
  items: [
    { k: 0, v: row(1, 'Sally', 'sally@x.test') },
    { k: 1, v: row(2, 'Gillian', 'gil@x.test') },
    { k: 2, v: row(3, 'Eva', 'eva@x.test') }
  ]
}

describe('ValueTable', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  })

  it('filters the rows by any cell and says how many match', async () => {
    const w = mount(ValueTable, { props: { node: list } })
    expect(w.findAll('tbody tr')).toHaveLength(3)
    await w.get('[data-test="filter-rows"]').setValue('gil')
    expect(w.findAll('tbody tr')).toHaveLength(1)
    expect(w.text()).toContain('1 row')
  })

  it('hides a column from the picker and counts the shown ones', async () => {
    const w = mount(ValueTable, { props: { node: list } })
    expect(w.get('[data-test="columns-button"]').text()).toContain('3 of 3')
    await w.get('[data-test="columns-button"]').trigger('click')
    await (document.querySelector('[data-test="column-email"]') as HTMLInputElement).click()
    await w.vm.$nextTick()
    expect(w.get('[data-test="columns-button"]').text()).toContain('2 of 3')
    expect(w.findAll('thead th').map((th) => th.text())).toEqual(['#', 'id', 'name'])
  })

  it('keeps the last shown column: its box is disabled and stays checked', async () => {
    const w = mount(ValueTable, { props: { node: list } })
    await w.get('[data-test="columns-button"]').trigger('click')
    const box = (name: string) =>
      document.querySelector(`[data-test="column-${name}"]`) as HTMLInputElement
    box('email').click()
    box('name').click()
    await w.vm.$nextTick()
    expect(w.get('[data-test="columns-button"]').text()).toContain('1 of 3')
    expect(box('id').disabled).toBe(true)
    box('id').click()
    await w.vm.$nextTick()
    expect(box('id').checked).toBe(true)
    expect(w.findAll('thead th').map((th) => th.text())).toEqual(['#', 'id'])
    box('name').click() // another column back: the last one is free again
    await w.vm.$nextTick()
    expect(box('id').disabled).toBe(false)
  })
})

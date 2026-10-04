import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import type { ValueNode } from '@shared/types'
import ValueTree from './ValueTree.vue'

const str = (v: string): ValueNode => ({ t: 'string', v, len: v.length })
const node: ValueNode = {
  t: 'array',
  list: false,
  count: 2,
  items: [
    { k: 'title', v: str('sunt aut facere') },
    {
      k: 'address',
      v: {
        t: 'array',
        list: false,
        count: 1,
        items: [{ k: 'city', v: str('Gwenborough') }]
      }
    }
  ]
}

describe('ValueTree with a find query', () => {
  it('marks the matches in keys and values and opens the branches that hold one', () => {
    const w = mount(ValueTree, { props: { node, open: true, find: 'bor' } })
    // the nested array opened by itself because "Gwenborough" matches
    expect(w.text()).toContain('city')
    const marks = w.findAll('mark').map((m) => m.text())
    expect(marks).toEqual(['bor'])
    const w2 = mount(ValueTree, { props: { node, open: true, find: 'TIT' } })
    expect(w2.findAll('mark').map((m) => m.text())).toEqual(['tit'])
    expect(w2.text()).not.toContain('city') // nothing to show in there
  })

  it('renders without marks when there is no query', () => {
    const w = mount(ValueTree, { props: { node, open: true } })
    expect(w.findAll('mark')).toHaveLength(0)
    expect(w.text()).not.toContain('city')
  })
})

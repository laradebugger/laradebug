import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import DiffView from './DiffView.vue'
import { diffLines, hunks } from '../../utils/diff'

describe('DiffView', () => {
  it('renders hunks with their headers and marks added and removed lines', () => {
    const w = mount(DiffView, { props: { hunks: hunks(diffLines('a\nb\nc', 'a\nB\nc\nd')) } })
    expect(w.get('[data-test="diff-hunk"]').text()).toMatch(/^@@ -1,3 \+1,4 @@/)
    expect(w.findAll('[data-test="diff-del"]').map((l) => l.text())).toEqual(['b'])
    expect(w.findAll('[data-test="diff-add"]').map((l) => l.text())).toEqual(['B', 'd'])
    expect(w.findAll('[data-test="diff-same"]')).toHaveLength(2)
  })

  it('says so when nothing changes', () => {
    expect(mount(DiffView, { props: { hunks: [] } }).text()).toContain('No change')
  })
})

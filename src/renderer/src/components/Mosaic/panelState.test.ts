import { describe, it, expect } from 'vitest'
import { panelState } from './panelState'

const base = {
  off: false,
  expandedSelf: false,
  expandedElsewhere: false,
  count: 3,
  collapsed: false
}

describe('panelState', () => {
  it('is open by default and collapsed when the user said so', () => {
    expect(panelState(base)).toBe('open')
    expect(panelState({ ...base, collapsed: true })).toBe('collapsed')
  })
  it('is empty with no rows, even when collapsed, unless it says it has content', () => {
    expect(panelState({ ...base, count: 0, collapsed: true })).toBe('empty')
    expect(panelState({ ...base, count: 0, hasContent: true })).toBe('open')
    expect(panelState({ ...base, count: 0, hasContent: true, collapsed: true })).toBe('collapsed')
  })
  it('is a strip while another panel is expanded, whatever else is true', () => {
    expect(panelState({ ...base, expandedElsewhere: true, count: 0 })).toBe('strip')
    expect(panelState({ ...base, expandedElsewhere: true, collapsed: true })).toBe('strip')
  })
  it('stays open while it is the expanded one, even with no rows', () => {
    expect(panelState({ ...base, expandedSelf: true, count: 0, collapsed: true })).toBe('open')
  })
  it('off beats everything', () => {
    expect(panelState({ ...base, off: true, expandedSelf: true })).toBe('off')
    expect(panelState({ ...base, off: true, expandedElsewhere: true })).toBe('off')
  })
})

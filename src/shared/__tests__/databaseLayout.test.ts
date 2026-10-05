import { describe, it, expect } from 'vitest'
import { isDatabaseLayout, DEFAULT_DATABASE_LAYOUT } from '../types'

describe('isDatabaseLayout', () => {
  it('accepts the default and a full record', () => {
    expect(isDatabaseLayout(DEFAULT_DATABASE_LAYOUT)).toBe(true)
    expect(
      isDatabaseLayout({
        view: 'open',
        height: 40,
        columnWidth: 230,
        pinned: ['users'],
        recent: ['sites'],
        tabs: [
          { kind: 'table', table: 'users' },
          { kind: 'sql', sql: 'select 1' }
        ],
        activeTab: 1
      })
    ).toBe(true)
  })

  it('rejects a bad view, a height outside 15–85, a tab of an unknown kind, an active index out of range', () => {
    const ok = { ...DEFAULT_DATABASE_LAYOUT, tabs: [{ kind: 'table', table: 'a' }], activeTab: 0 }
    expect(isDatabaseLayout({ ...ok, view: 'huge' })).toBe(false)
    expect(isDatabaseLayout({ ...ok, height: 90 })).toBe(false)
    expect(isDatabaseLayout({ ...ok, tabs: [{ kind: 'activity' }] })).toBe(true)
    expect(isDatabaseLayout({ ...ok, tabs: [{ kind: 'timeline' }] })).toBe(false)
    expect(isDatabaseLayout({ ...ok, activeTab: 3 })).toBe(false)
    expect(isDatabaseLayout(null)).toBe(false)
  })
  it('accepts a layout from before docking, and validates the dock and its width', () => {
    const old = {
      view: 'open',
      height: 40,
      columnWidth: 230,
      pinned: [],
      recent: [],
      tabs: [],
      activeTab: null
    }
    expect(isDatabaseLayout(old)).toBe(true)
    expect(DEFAULT_DATABASE_LAYOUT.assistantDock).toBe('code')
    expect(DEFAULT_DATABASE_LAYOUT.assistantWidth).toBe(380)
    expect(isDatabaseLayout({ ...old, assistantDock: 'drawer', assistantWidth: 420 })).toBe(true)
    expect(isDatabaseLayout({ ...old, assistantDock: 'sidebar' })).toBe(false)
    expect(isDatabaseLayout({ ...old, assistantWidth: 100 })).toBe(false)
    expect(isDatabaseLayout({ ...old, assistantWidth: 900 })).toBe(false)
  })
})

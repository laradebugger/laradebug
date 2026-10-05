import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useUIStore } from './uiStore'

describe('uiStore', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('holds one insert request until the editor takes it', () => {
    const ui = useUIStore()
    expect(ui.insertRequest).toBeNull()
    ui.requestInsert('x')
    expect(ui.insertRequest).toEqual({ code: 'x', mode: 'cursor', at: expect.any(Number) })
    ui.requestInsert('y', 'all')
    expect(ui.insertRequest).toMatchObject({ code: 'y', mode: 'all' })
    ui.clearInsert()
    expect(ui.insertRequest).toBeNull()
  })
  it('keeps the editor selection, and drops an empty one', () => {
    const ui = useUIStore()
    ui.setSelection({ text: '$a', from: 1, to: 1 })
    expect(ui.selection).toEqual({ text: '$a', from: 1, to: 1 })
    ui.setSelection(null)
    expect(ui.selection).toBeNull()
  })
})

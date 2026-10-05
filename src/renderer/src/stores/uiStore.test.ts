import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useUIStore } from './uiStore'

describe('uiStore', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('holds one insert request until the editor takes it', () => {
    const ui = useUIStore()
    expect(ui.insertRequest).toBeNull()
    ui.requestInsert('x')
    expect(ui.insertRequest).toEqual({ code: 'x', at: expect.any(Number) })
    ui.clearInsert()
    expect(ui.insertRequest).toBeNull()
  })
})

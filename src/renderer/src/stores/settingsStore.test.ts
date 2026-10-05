import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSettingsStore } from './settingsStore'

describe('settingsStore pages', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('opens on General first, maps the old tab ids, and remembers the last page', () => {
    const s = useSettingsStore()
    s.openModal()
    expect(s.page).toBe('general')
    s.openModal('debugger')
    expect(s.page).toBe('capture')
    s.openModal('ai')
    expect(s.page).toBe('assistant')
    s.openModal('docker')
    expect(s.page).toBe('environment')
    s.openModal('remotes')
    s.closeModal()
    s.openModal()
    expect(s.page).toBe('remotes')
    expect(s.showModal).toBe(true)
  })
})

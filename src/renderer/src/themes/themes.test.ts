import { describe, it, expect, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { appThemes } from './app'
import { useTheme } from '../composables/useTheme'

describe('status tokens', () => {
  beforeEach(() => setActivePinia(createPinia()))

  it('has an info colour in both themes', () => {
    expect(appThemes.dark.info).toBe('#60a5fa')
    expect(appThemes.light.info).toBe('#1d4ed8')
  })

  it('applies --info-color to the document root', () => {
    useTheme().applyTheme('dark')
    expect(document.documentElement.style.getPropertyValue('--info-color')).toBe('#60a5fa')
  })
})

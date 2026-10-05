import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import ProjectAvatar from './ProjectAvatar.vue'

describe('ProjectAvatar', () => {
  it('an initial sits on the zinc chip surface, with no colour of its own', () => {
    const w = mount(ProjectAvatar, { props: { name: 'shop-api', size: 24 } })
    const tile = w.get('[data-test="avatar-initial"]')
    expect(tile.text()).toBe('S')
    expect(tile.classes()).toContain('theme-bg-tertiary')
    expect(tile.attributes('style') ?? '').not.toContain('hsl')
  })

  it('the selected project’s initial takes the accent', () => {
    const w = mount(ProjectAvatar, { props: { name: 'shop-api', size: 24, active: true } })
    const tile = w.get('[data-test="avatar-initial"]')
    expect(tile.classes()).toContain('theme-accent-bg')
    expect(tile.classes()).not.toContain('theme-bg-tertiary')
  })

  it('the letter is centred: a flex box with line-height 1', () => {
    const w = mount(ProjectAvatar, { props: { name: 'x', size: 36 } })
    const tile = w.get('[data-test="avatar-initial"]')
    expect(tile.classes()).toEqual(
      expect.arrayContaining(['items-center', 'justify-center', 'leading-none'])
    )
  })
})

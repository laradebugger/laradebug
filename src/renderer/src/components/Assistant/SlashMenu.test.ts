import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import SlashMenu from './SlashMenu.vue'
import type { SlashAction } from '../../assistant/actions'

const actions: SlashAction[] = [
  { id: 'explain', label: '/explain', description: 'What this code does', prompt: 'p' },
  { id: 'fix', label: '/fix', description: 'Fix what went wrong', prompt: 'p' },
  {
    id: 'clear',
    label: '/clear',
    description: 'Clear the conversation (it stays in History)',
    prompt: null,
    aliases: ['new']
  }
]

describe('SlashMenu', () => {
  it('filters by the query and picks with Enter', async () => {
    const w = mount(SlashMenu, { props: { query: 'f', actions } })
    expect(w.findAll('[data-test^="slash-"]').map((r) => r.attributes('data-test'))).toEqual([
      'slash-fix'
    ])
    ;(w.vm as unknown as { pickActive: () => void }).pickActive()
    expect(w.emitted('pick')![0][0]).toMatchObject({ id: 'fix' })
  })

  it('moves the selection with the arrows', async () => {
    const w = mount(SlashMenu, { props: { query: '', actions } })
    ;(w.vm as unknown as { move: (d: number) => void }).move(1)
    await w.vm.$nextTick()
    expect(w.get('[data-test="slash-fix"]').attributes('aria-selected')).toBe('true')
  })

  it('/clear answers to its old name too: typing new still finds it', async () => {
    const w = mount(SlashMenu, { props: { query: 'new', actions } })
    expect(w.findAll('[data-test^="slash-"]').map((r) => r.attributes('data-test'))).toEqual([
      'slash-clear'
    ])
  })
})

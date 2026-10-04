import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import CommandPalette from './CommandPalette.vue'
import { usePalette } from '../../composables/usePalette'

describe('CommandPalette', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    usePalette().close()
  })

  it('is a combobox over a listbox, shows the pinned group chip and the empty text', async () => {
    const p = usePalette()
    const off = p.register({
      id: 'files',
      label: 'Files',
      placeholder: 'Search files…',
      emptyText: 'No file matches',
      search: (q) => (q ? [] : [{ id: 'a', title: 'User.php', subtitle: 'app/Models' }]),
      select: vi.fn()
    })
    const w = mount(CommandPalette)
    p.open({ group: 'files' })
    await vi.advanceTimersByTimeAsync(60)
    await nextTick()
    const input = document.querySelector<HTMLInputElement>('#overlays [role="combobox"]')!
    expect(input.placeholder).toBe('Search files…')
    expect(document.activeElement).toBe(input)
    expect(document.querySelector('#overlays [data-test="chip"]')?.textContent).toContain('Files')
    const option = document.querySelector('#overlays [role="option"]')!
    expect(option.getAttribute('aria-selected')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe(option.id)
    expect(option.textContent).toContain('User.php')
    p.setQuery('zzz')
    await vi.advanceTimersByTimeAsync(60)
    await nextTick()
    expect(document.querySelector('#overlays [role="listbox"]')?.textContent).toContain(
      'No file matches'
    )
    w.unmount()
    off()
  })
})

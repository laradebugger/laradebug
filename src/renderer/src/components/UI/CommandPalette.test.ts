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
  it("shows section headings inside a group, the selected row's preview with its fields, and the snippet keys", async () => {
    const p = usePalette()
    const off = p.register({
      id: 'snippets',
      label: 'Snippets',
      placeholder: 'Search snippets…',
      emptyText: 'No snippet matches',
      search: () => [
        {
          id: 'a',
          title: 'Failed deployments',
          section: 'This project · Deployments',
          preview: "where('s', ${1:'failed'})"
        },
        { id: 'b', title: 'Logs', section: 'This project · Deployments', preview: 'x' },
        { id: 'c', title: 'Query log', section: 'Everywhere', preview: 'y' }
      ],
      select: vi.fn()
    })
    const w = mount(CommandPalette)
    p.open({ group: 'snippets' })
    await vi.advanceTimersByTimeAsync(60)
    await nextTick()
    const sections = [...document.querySelectorAll('#overlays [data-test="palette-section"]')].map(
      (e) => e.textContent?.trim()
    )
    expect(sections).toEqual(['This project · Deployments', 'Everywhere'])
    const previews = document.querySelectorAll('#overlays [data-test="palette-preview"]')
    expect(previews).toHaveLength(1)
    expect(previews[0].querySelector('.snippet-field')?.textContent).toBe("${1:'failed'}")
    const footer = document.querySelector('#overlays')?.textContent ?? ''
    expect(footer).toContain('insert and run')
    expect(footer).toContain('open as a tab')
    w.unmount()
    off()
  })
})

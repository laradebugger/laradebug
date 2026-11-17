import { describe, it, expect, beforeEach, vi } from 'vitest'
import { usePalette, type PaletteProvider, type PaletteItem } from './usePalette'

function items(prefix: string, n: number): PaletteItem[] {
  return Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}`, title: `${prefix} ${i}` }))
}

function provider(
  id: PaletteProvider['id'],
  list: PaletteItem[],
  select = vi.fn()
): PaletteProvider {
  return {
    id,
    label: id,
    placeholder: `Search ${id}…`,
    emptyText: `No ${id}`,
    search: (q) => list.filter((i) => i.title.includes(q)),
    select
  }
}

describe('usePalette', () => {
  let offs: Array<() => void> = []
  beforeEach(() => {
    vi.useFakeTimers()
    offs.forEach((f) => f())
    offs = []
    usePalette().close()
  })

  it('pinned: searches one group up to 50; unpinned: every group up to 6 with a more row', async () => {
    const p = usePalette()
    offs.push(p.register(provider('files', items('file', 60))))
    offs.push(p.register(provider('snippets', items('snip', 2))))
    p.open({ group: 'files' })
    await vi.advanceTimersByTimeAsync(60)
    expect(p.results.value).toEqual([{ group: 'files', items: expect.any(Array), more: 10 }])
    expect(p.results.value[0].items).toHaveLength(50)
    p.pin(null)
    await vi.advanceTimersByTimeAsync(60)
    expect(p.results.value.map((r) => [r.group, r.items.length, r.more])).toEqual([
      ['files', 6, 54],
      ['snippets', 2, 0]
    ])
    expect(p.rows.value.filter((r) => 'more' in r)).toHaveLength(1)
  })

  it('Tab moves the pin to the next group, Backspace on an empty query unpins', () => {
    const p = usePalette()
    offs.push(p.register(provider('files', [])))
    offs.push(p.register(provider('snippets', [])))
    p.open({ group: 'files' })
    p.pinNext(1)
    expect(p.state.value.group).toBe('snippets')
    p.pinNext(1)
    expect(p.state.value.group).toBe('files')
    p.pin(null)
    expect(p.state.value.group).toBeNull()
  })

  it('arrows cross groups, Enter and Alt+Enter select with the modifier', async () => {
    const select = vi.fn()
    const p = usePalette()
    offs.push(p.register(provider('files', items('file', 1), select)))
    offs.push(p.register(provider('snippets', items('snip', 1), select)))
    p.open()
    await vi.advanceTimersByTimeAsync(60)
    expect(p.state.value.selected).toBe(0)
    p.move(1)
    expect(p.rows.value[p.state.value.selected]).toMatchObject({ group: 'snippets' })
    p.activate({ alt: true, meta: false })
    expect(select).toHaveBeenCalledWith(expect.objectContaining({ id: 'snip0' }), {
      alt: true,
      meta: false
    })
    expect(p.state.value.open).toBe(false)
  })

  it('drops a result for a query that is no longer current', async () => {
    const p = usePalette()
    let resolveSlow: (v: PaletteItem[]) => void = () => {}
    const slow: PaletteProvider = {
      id: 'files',
      label: 'f',
      placeholder: '',
      emptyText: '',
      search: (q) =>
        q === 'a' ? new Promise((r) => (resolveSlow = r)) : [{ id: 'b', title: 'b' }],
      select: vi.fn()
    }
    offs.push(p.register(slow))
    p.open({ group: 'files' })
    p.setQuery('a')
    await vi.advanceTimersByTimeAsync(60)
    p.setQuery('b')
    await vi.advanceTimersByTimeAsync(60)
    expect(p.results.value[0].items.map((i) => i.id)).toEqual(['b'])
    resolveSlow([{ id: 'a', title: 'a' }])
    await vi.advanceTimersByTimeAsync(0)
    expect(p.results.value[0].items.map((i) => i.id)).toEqual(['b'])
  })

  it('passes the filter to the provider and clears it on close', () => {
    const search = vi.fn().mockReturnValue([])
    const p = usePalette()
    offs.push(
      p.register({
        id: 'captures',
        label: 'c',
        placeholder: '',
        emptyText: '',
        search,
        select: vi.fn()
      })
    )
    p.open({ group: 'captures', filter: 'sql' })
    vi.advanceTimersByTime(60)
    expect(search).toHaveBeenCalledWith('', expect.any(AbortSignal), 'sql')
    p.close()
    expect(p.state.value.filter).toBeUndefined()
  })
})

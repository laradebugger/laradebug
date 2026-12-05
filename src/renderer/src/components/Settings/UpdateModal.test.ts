import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import UpdateModal from './UpdateModal.vue'

let push: (status: unknown) => void = () => {}
const api = {
  getAppInfo: vi.fn(async () => ({ version: '0.0.24' })),
  onUpdateStatus: vi.fn((cb: (s: unknown) => void) => {
    push = cb
    return () => {}
  }),
  updateDownload: vi.fn(async () => {}),
  updateInstall: vi.fn()
}

const releases = [
  {
    version: '0.0.27',
    date: '2026-10-05T20:28:47Z',
    highlights: ['Snippets per project'],
    added: [{ scope: 'snippets', text: 'the Snippets tab' }],
    improved: [],
    fixed: [{ scope: 'ui', text: 'load the projects at start' }],
    text: null
  },
  {
    version: '0.0.26',
    date: '2026-07-01T20:27:39Z',
    highlights: [],
    added: [],
    improved: [],
    fixed: [],
    text: null
  },
  {
    version: '0.0.25',
    date: '2026-06-29T22:58:35Z',
    highlights: [],
    added: [],
    improved: [],
    fixed: [],
    text: 'Old notes'
  }
]
const statusOf = (over: Record<string, unknown> = {}) => ({
  state: 'available',
  info: { version: '0.0.27' },
  releases,
  ...over
})

async function setup(status: unknown = statusOf()) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  vi.clearAllMocks()
  window.electronAPI = api as never
  const w = mount(UpdateModal, { attachTo: '#app' })
  await flushPromises()
  push(status)
  await flushPromises()
  return w
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const text = () => document.querySelector('#overlays')?.textContent?.replace(/\s+/g, ' ') ?? ''

describe('UpdateModal', () => {
  beforeEach(() => vi.useRealTimers())

  it('lists every version it would install, newest first, the current one at the foot', async () => {
    await setup()
    const rows = all('[data-test="update-version"]').map((r) =>
      r.textContent?.replace(/\s+/g, ' ').trim()
    )
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('v0.0.27')
    expect(rows[1]).toContain('v0.0.26')
    expect(text()).toContain('v0.0.24 → v0.0.27 · 3 versions')
    expect(q('[data-test="update-current"]')?.textContent).toContain('you have v0.0.24')
  })

  it('shows the highlights, and All changes grouped with a count and a filter', async () => {
    await setup()
    expect(all('[data-test="update-highlight"]').map((h) => h.textContent?.trim())).toEqual([
      'Snippets per project'
    ])
    const changesTab = q('[data-test="tab-changes"]')!
    expect(changesTab.textContent).toContain('2')
    expect(q('[data-test="tab-highlights"]')?.getAttribute('aria-selected')).toBe('true')
    changesTab.click()
    await flushPromises()
    // the selected tab says so (and reads as primary text)
    expect(changesTab.getAttribute('aria-selected')).toBe('true')
    expect(q('[data-test="tab-highlights"]')?.getAttribute('aria-selected')).toBe('false')
    const changes = () =>
      all('[data-test="update-change"]').map((c) =>
        [...c.children].map((part) => part.textContent?.trim()).join(' ')
      )
    expect(changes()).toEqual(['snippets the Snippets tab', 'ui load the projects at start'])
    expect(text()).toContain('New')
    expect(text()).toContain('Fixed')
    const filter = q('[data-test="update-filter"]') as HTMLInputElement
    filter.value = 'projects'
    filter.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(changes()).toEqual(['ui load the projects at start'])
  })

  it('selecting a version shows its notes; one without sections shows its text, or No notes', async () => {
    await setup()
    all('[data-test="update-version"]')[2].click()
    await flushPromises()
    expect(q('[data-test="update-text"]')?.textContent).toContain('Old notes')
    all('[data-test="update-version"]')[1].click()
    await flushPromises()
    expect(text()).toContain('No notes for this version')
  })

  it('release text is never HTML', async () => {
    await setup(
      statusOf({
        releases: [{ ...releases[0], highlights: ['<img src=x onerror="alert(1)">'] }]
      })
    )
    expect(q('#overlays img[src="x"]')).toBeNull()
    expect(text()).toContain('<img src=x onerror="alert(1)">')
  })

  it('the footer follows the state: Download, the progress, Restart and update', async () => {
    await setup()
    q('[data-test="update-download"]')!.click()
    expect(api.updateDownload).toHaveBeenCalled()
    push(
      statusOf({
        state: 'downloading',
        progress: { percent: 64.2, total: 118e6, transferred: 75e6, bytesPerSecond: 1 }
      })
    )
    await flushPromises()
    expect(text()).toContain('Downloading · 64% of 118 MB')
    expect(q('[data-test="update-download"]')).toBeNull()
    push(statusOf({ state: 'downloaded' }))
    await flushPromises()
    q('[data-test="update-install"]')!.click()
    expect(api.updateInstall).toHaveBeenCalled()
  })

  it("without releases on the status, the updater's own notes still show one version", async () => {
    await setup(
      statusOf({
        releases: undefined,
        info: { version: '0.0.27', releaseNotes: '## Highlights\n- X\n' }
      })
    )
    expect(all('[data-test="update-version"]')).toHaveLength(1)
    expect(all('[data-test="update-highlight"]').map((h) => h.textContent?.trim())).toEqual(['X'])
    expect(text()).toContain('v0.0.24 → v0.0.27 · 1 version')
  })

  it('Later sticks when the notes arrive; a newer version opens it again', async () => {
    await setup(statusOf({ releases: undefined }))
    ;[...document.querySelectorAll<HTMLElement>('#overlays button')]
      .find((b) => b.textContent?.trim() === 'Later')!
      .click()
    await flushPromises()
    expect(q('[data-test="update-version"]')).toBeNull()
    push(statusOf())
    await flushPromises()
    expect(q('[data-test="update-version"]')).toBeNull()
    push(statusOf({ info: { version: '0.0.28' }, releases: undefined }))
    await flushPromises()
    expect(q('[data-test="update-version"]')).not.toBeNull()
  })

  it('the version list scrolls on its own and the arrows move focus to the row', async () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...releases[1],
      version: `0.1.${20 - i}`
    }))
    await setup(statusOf({ info: { version: '0.1.20' }, releases: many }))
    const rows = all('[data-test="update-version"]')
    expect(rows[0].closest('[data-test="update-versions"]')?.className).toContain('overflow-y-auto')
    expect(rows.map((r) => r.tabIndex)).toEqual(rows.map((_, i) => (i === 0 ? 0 : -1)))
    const scrolled = vi.fn()
    rows[1].scrollIntoView = scrolled
    rows[0].focus()
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    await flushPromises()
    expect(document.activeElement).toBe(all('[data-test="update-version"]')[1])
    expect(scrolled).toHaveBeenCalled()
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'End', bubbles: true })
    )
    await flushPromises()
    expect(document.activeElement?.textContent).toContain('v0.1.1')
  })

  it('keeps the chosen tab and filter when the full notes replace the first ones', async () => {
    await setup(
      statusOf({
        releases: undefined,
        info: { version: '0.0.27', releaseNotes: '## Highlights\n- X\n## New\n- **a** b\n' }
      })
    )
    q('[data-test="tab-changes"]')!.click()
    await flushPromises()
    const filter = q('[data-test="update-filter"]') as HTMLInputElement
    filter.value = 'snip'
    filter.dispatchEvent(new Event('input'))
    await flushPromises()
    push(statusOf())
    await flushPromises()
    expect((q('[data-test="update-filter"]') as HTMLInputElement | null)?.value).toBe('snip')
  })
})

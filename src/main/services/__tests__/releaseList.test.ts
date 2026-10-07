import { describe, it, expect, vi } from 'vitest'
import { loadReleaseNotes, RELEASES_URL } from '../releaseList'

const release = (tag: string, body = '', extra = {}) => ({
  tag_name: tag,
  published_at: '2026-10-05T20:28:47Z',
  body,
  draft: false,
  prerelease: false,
  ...extra
})
const ok = (data: unknown) =>
  vi.fn(async () => ({ ok: true, json: async () => data }) as unknown as Response)

describe('loadReleaseNotes', () => {
  it('keeps only versions after the current one, up to the offered one, newest first', async () => {
    const fetchFn = ok([
      release('v0.0.28'),
      release('v0.0.27', '## Highlights\n- A\n'),
      release('v0.0.26'),
      release('v0.0.25'),
      release('v0.0.24'),
      release('v0.0.27-beta', '', { prerelease: true }),
      release('v0.0.29', '', { draft: true })
    ])
    const list = await loadReleaseNotes({
      current: '0.0.24',
      offered: { version: '0.0.27' },
      token: 't',
      fetchFn
    })
    expect(list.map((r) => r.version)).toEqual(['0.0.27', '0.0.26', '0.0.25'])
    expect(list[0].highlights).toEqual(['A'])
    expect(list[0].date).toBe('2026-10-05T20:28:47Z')
  })

  it('asks only the fixed API URL, with the token', async () => {
    const fetchFn = ok([])
    await loadReleaseNotes({
      current: '0.0.26',
      offered: { version: '0.0.27' },
      token: 'secret',
      fetchFn
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(RELEASES_URL)
    expect(RELEASES_URL).toBe(
      'https://api.github.com/repos/ParadoxNL/laratinker/releases?per_page=30'
    )
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer secret')
    expect(init.signal).toBeDefined()
  })

  it("falls back to the updater's own notes when the list fails or misses the offered version", async () => {
    const offered = {
      version: '0.0.27',
      releaseDate: '2026-10-05',
      releaseNotes: '## Highlights\n- B\n'
    }
    const failing = [
      vi.fn(async () => {
        throw new Error('offline')
      }),
      vi.fn(async () => ({ ok: false, status: 403 }) as Response),
      ok([]),
      ok({ message: 'not a list' })
    ]
    for (const fetchFn of failing) {
      const list = await loadReleaseNotes({
        current: '0.0.26',
        offered,
        token: 't',
        fetchFn: fetchFn as never
      })
      expect(list).toEqual([expect.objectContaining({ version: '0.0.27', highlights: ['B'] })])
    }
  })

  it('the updater may give notes as a list per version', async () => {
    const offered = {
      version: '0.0.27',
      releaseNotes: [{ version: '0.0.27', note: '## Fixed\n- c\n' }]
    }
    const list = await loadReleaseNotes({ current: '0.0.26', offered, fetchFn: ok([]) })
    expect(list[0].fixed).toEqual([{ scope: null, text: 'c' }])
  })

  it("uses the updater's own notes for the offered version when GitHub's body is empty", async () => {
    const fetchFn = ok([release('v0.0.29'), release('v0.0.28', '## Fixed\n- **ui** older\n')])
    const list = await loadReleaseNotes({
      current: '0.0.27',
      offered: { version: '0.0.29', releaseNotes: '## Highlights\n- From the yml\n' },
      fetchFn
    })
    expect(list.map((r) => r.version)).toEqual(['0.0.29', '0.0.28'])
    expect(list[0].highlights).toEqual(['From the yml'])
    expect(list[0].date).toBe('2026-10-05T20:28:47Z')
    expect(list[1].fixed).toEqual([{ scope: 'ui', text: 'older' }])
  })
})

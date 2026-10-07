import { compareVersions, parseReleaseNotes } from '../../shared/releaseNotes'
import type { ReleaseNotes } from '../../shared/types'

/** The only place the updater's token is sent: a constant, never built from release data */
export const RELEASES_URL = 'https://api.github.com/repos/ParadoxNL/laratinker/releases?per_page=30'

interface Offered {
  version: string
  releaseDate?: string
  releaseNotes?: unknown
}

interface GitHubRelease {
  tag_name?: string
  published_at?: string | null
  body?: string | null
  draft?: boolean
  prerelease?: boolean
}

/** electron-updater gives notes as a string, or as a list of { version, note } */
function notesText(notes: unknown): string {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (n && typeof n === 'object' && 'note' in n ? String(n.note ?? '') : ''))
      .join('\n\n')
  }
  return ''
}

const isEmpty = (r: ReleaseNotes): boolean =>
  !r.highlights.length && !r.added.length && !r.fixed.length && !r.text

/**
 * The notes of every release the update brings: after the running version, up to the offered
 * one, newest first. Read from the GitHub API with the updater's read-only token; anything that
 * goes wrong falls back to the notes the updater itself reported. Never rejects.
 */
export async function loadReleaseNotes(opts: {
  current: string
  offered: Offered
  token?: string
  fetchFn?: typeof fetch
}): Promise<ReleaseNotes[]> {
  const { current, offered, token, fetchFn = fetch } = opts
  const fallback = [
    parseReleaseNotes(offered.version, offered.releaseDate ?? null, notesText(offered.releaseNotes))
  ]
  try {
    const res = await fetchFn(RELEASES_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) return fallback
    const data = (await res.json()) as unknown
    if (!Array.isArray(data)) return fallback
    const list = (data as GitHubRelease[])
      .filter((r) => !r.draft && !r.prerelease && typeof r.tag_name === 'string')
      .map((r) => ({ ...r, version: r.tag_name!.replace(/^v/, '') }))
      .filter(
        (r) =>
          /^\d+(\.\d+)*$/.test(r.version) &&
          compareVersions(r.version, current) > 0 &&
          compareVersions(r.version, offered.version) <= 0
      )
      .sort((a, b) => compareVersions(b.version, a.version))
      .map((r) => parseReleaseNotes(r.version, r.published_at ?? null, r.body))
    if (!list.some((r) => compareVersions(r.version, offered.version) === 0)) return fallback
    // electron-builder writes the notes into latest-mac.yml, not into the GitHub body; when the
    // body is empty, the offered version's notes are the ones the updater read from the yml
    const own = fallback[0]
    return list.map((r) =>
      compareVersions(r.version, offered.version) === 0 && isEmpty(r) && !isEmpty(own)
        ? { ...own, date: own.date ?? r.date }
        : r
    )
  } catch {
    return fallback
  }
}

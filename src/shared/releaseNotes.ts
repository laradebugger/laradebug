// Release notes: each pull request writes its own under "## Release note", the release draft
// gathers them (scripts/release-draft.ts), and the app reads the published body back.
// No runtime imports: the scripts load this file with Node's type stripping.
import type { ReleaseChange, ReleaseNotes } from './types'

/** Stands in the Highlights until someone writes them; never read back as a highlight */
export const HIGHLIGHTS_PLACEHOLDER = '(write 3–6 highlights)'

export type ChangeKind = 'new' | 'improved' | 'fixed'

export interface NoteEntry {
  kind: ChangeKind
  text: string
}

/** What a pull request's "## Release note" section says: nothing for users, or lines by kind */
export type PrReleaseNote = { none: true } | { none: false; entries: NoteEntry[] }

const KIND_LABEL: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' }

function sectionLines(body: string, heading: RegExp): string[] | null {
  const lines = body.replace(/\r\n/g, '\n').split('\n')
  const start = lines.findIndex((l) => heading.test(l.trim()))
  if (start === -1) return null
  const out: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2}\s/.test(line.trim())) break
    out.push(line)
  }
  // HTML comments (the template's hints) are not part of the note
  return out
    .join('\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
}

/**
 * Reads the "## Release note" section of a PR description. Each line is `- New: …`,
 * `- Improved: …` or `- Fixed: …`; `none` (any case) says the PR changes nothing a user sees.
 * Null when there is no section, or when it holds neither `none` nor a single valid line.
 */
export function parsePrReleaseNote(body: string | null | undefined): PrReleaseNote | null {
  const lines = sectionLines(body ?? '', /^##\s+Release notes?\s*$/i)
  if (!lines || lines.length === 0) return null
  if (lines.length === 1 && /^[-*]?\s*`?none`?\.?$/i.test(lines[0])) return { none: true }
  const entries: NoteEntry[] = []
  for (const line of lines) {
    const m = /^[-*]\s+(New|Improved|Fixed)\s*:\s*(\S.*)$/i.exec(line)
    if (!m) continue
    entries.push({ kind: m[1].toLowerCase() as ChangeKind, text: m[2].trim() })
  }
  return entries.length ? { none: false, entries } : null
}

/** Why a PR description fails the release note rule, or null when it passes */
export function releaseNoteProblem(body: string | null | undefined): string | null {
  const lines = sectionLines(body ?? '', /^##\s+Release notes?\s*$/i)
  if (!lines) return 'has no "## Release note" section'
  if (parsePrReleaseNote(body)) {
    const stray = lines.filter(
      (l) => !/^[-*]\s+(New|Improved|Fixed)\s*:\s*\S/i.test(l) && !/^[-*]?\s*`?none`?\.?$/i.test(l)
    )
    return stray.length
      ? `has lines in "## Release note" that are not "- New: …", "- Improved: …" or "- Fixed: …": ${stray.join(' | ')}`
      : null
  }
  return lines.length
    ? 'needs lines like "- Fixed: what the user notices" in "## Release note", or "none"'
    : 'has an empty "## Release note" section; write the change for users, or "none"'
}

/** The release body: Highlights (kept as written, else the placeholder), then New, Improved, Fixed */
export function composeReleaseBody(highlights: string[], entries: NoteEntry[]): string {
  const hl = highlights.length ? highlights : [HIGHLIGHTS_PLACEHOLDER]
  const out = ['## Highlights', ...hl.map((h) => `- ${h}`), '']
  for (const kind of ['new', 'improved', 'fixed'] as const) {
    const lines = entries.filter((e) => e.kind === kind)
    if (lines.length) out.push(`## ${KIND_LABEL[kind]}`, ...lines.map((e) => `- ${e.text}`), '')
  }
  return out.join('\n')
}

/** The next version from the last one and the commits since: breaking → major, feat → minor, else patch */
export function nextVersion(last: string, subjects: string[], bodies: string[] = []): string {
  const [major, minor, patch] = last
    .replace(/^v/, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const breaking =
    subjects.some((s) => /^[a-z]+(\([^)]*\))?!:/.test(s)) ||
    bodies.some((b) => /^BREAKING[ -]CHANGE:/m.test(b))
  if (breaking) return `${major + 1}.0.0`
  if (subjects.some((s) => /^feat(\([^)]*\))?:/.test(s))) return `${major}.${minor + 1}.0`
  return `${major}.${minor}.${patch + 1}`
}

function change(line: string): ReleaseChange {
  if (line.startsWith('\\*')) return { scope: null, text: line.slice(1) }
  const m = /^\*\*([^*]+)\*\*\s+(.+)$/.exec(line)
  return m ? { scope: m[1], text: m[2] } : { scope: null, text: line }
}

/** A release body read back: the sections, or the text as written when it has none */
export function parseReleaseNotes(
  version: string,
  date: string | null,
  body: string | null | undefined
): ReleaseNotes {
  const notes: ReleaseNotes = {
    version,
    date,
    highlights: [],
    added: [],
    improved: [],
    fixed: [],
    text: null
  }
  const raw = (body ?? '').replace(/\r\n/g, '\n').trim()
  let section: 'highlights' | 'added' | 'improved' | 'fixed' | null = null
  let found = false
  for (const line of raw.split('\n')) {
    const heading = /^##\s+(Highlights|New|Improved|Fixed)\s*$/i.exec(line.trim())
    if (heading) {
      found = true
      const name = heading[1].toLowerCase()
      section =
        name === 'highlights'
          ? 'highlights'
          : name === 'new'
            ? 'added'
            : name === 'improved'
              ? 'improved'
              : 'fixed'
      continue
    }
    const item = /^[-*]\s+(.+)$/.exec(line.trim())
    if (!section || !item) continue
    if (section === 'highlights') {
      if (item[1] !== HIGHLIGHTS_PLACEHOLDER) notes.highlights.push(item[1])
    } else notes[section].push(change(item[1]))
  }
  if (!found) notes.text = raw || null
  return notes
}

/** -1, 0 or 1, comparing x.y.z numerically; a leading v is ignored */
export function compareVersions(a: string, b: string): number {
  const pa = a
    .replace(/^v/, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  const pb = b
    .replace(/^v/, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d) return d > 0 ? 1 : -1
  }
  return 0
}

/** electron-updater gives notes as a string, or as a list of { version, note } */
export function notesText(notes: unknown): string {
  if (typeof notes === 'string') return notes
  if (Array.isArray(notes)) {
    return notes
      .map((n) => (n && typeof n === 'object' && 'note' in n ? String(n.note ?? '') : ''))
      .join('\n\n')
  }
  return ''
}

// Release notes: written at release time from Conventional Commits, read back by the app.
// No runtime imports: the release script loads this file with Node's type stripping.
import type { ReleaseChange, ReleaseNotes } from './types'

const SUBJECT = /^(feat|fix)(?:\(([^)]+)\))?!?:\s*(.+)$/
/** Stands in the Highlights when /release has none yet; never read back as a highlight */
const PLACEHOLDER = '(write 3–6 highlights)'

/** The notes for a release: Highlights to fill or as given, then every feat and fix, oldest first */
export function formatReleaseNotes(subjects: string[], highlights: string[] = []): string {
  const added: string[] = []
  const fixed: string[] = []
  for (const s of subjects) {
    const m = SUBJECT.exec(s.trim())
    if (!m) continue
    const text = m[3].trim()
    // A scope is written bold; a scope-less subject that starts bold is escaped so it is not read as one
    const line = m[2] ? `- **${m[2]}** ${text}` : `- ${text.startsWith('**') ? '\\' : ''}${text}`
    ;(m[1] === 'feat' ? added : fixed).push(line)
  }
  const hl = highlights.length ? highlights.map((h) => `- ${h}`) : [`- ${PLACEHOLDER}`]
  const out = ['## Highlights', ...hl, '']
  if (added.length) out.push('## New', ...added, '')
  if (fixed.length) out.push('## Fixed', ...fixed, '')
  return out.join('\n')
}

function change(line: string): ReleaseChange {
  if (line.startsWith('\\*')) return { scope: null, text: line.slice(1) }
  const m = /^\*\*([^*]+)\*\*\s+(.+)$/.exec(line)
  return m ? { scope: m[1], text: m[2] } : { scope: null, text: line }
}

/** A release body read back: the three sections, or the text as written when it has none */
export function parseReleaseNotes(
  version: string,
  date: string | null,
  body: string | null | undefined
): ReleaseNotes {
  const notes: ReleaseNotes = { version, date, highlights: [], added: [], fixed: [], text: null }
  const raw = (body ?? '').replace(/\r\n/g, '\n').trim()
  let section: 'highlights' | 'added' | 'fixed' | null = null
  let found = false
  for (const line of raw.split('\n')) {
    const heading = /^##\s+(Highlights|New|Fixed)\s*$/i.exec(line.trim())
    if (heading) {
      found = true
      const name = heading[1].toLowerCase()
      section = name === 'highlights' ? 'highlights' : name === 'new' ? 'added' : 'fixed'
      continue
    }
    const item = /^[-*]\s+(.+)$/.exec(line.trim())
    if (!section || !item) continue
    if (section === 'highlights') {
      if (item[1] !== PLACEHOLDER) notes.highlights.push(item[1])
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

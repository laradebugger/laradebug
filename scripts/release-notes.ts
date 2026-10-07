// The release notes for the commits since the last tag: run by /release before `npm version`.
// node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/release-notes.ts [fromTag]
// HIGHLIGHTS="one per line" fills the Highlights section; without it a placeholder stands there.
import { execFileSync } from 'node:child_process'
import { formatReleaseNotes } from '../src/shared/releaseNotes.ts'

const git = (...args: string[]): string =>
  execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

// The last v* tag; with none yet, the whole history (said on stderr, so the notes file stays clean)
function lastTag(): string | null {
  try {
    return git('describe', '--tags', '--abbrev=0', '--match', 'v*')
  } catch {
    process.stderr.write('No v* tag yet: the notes cover every commit.\n')
    return null
  }
}
const from = process.argv[2] || lastTag()
const range = from ? `${from}..HEAD` : 'HEAD'
const subjects = git('log', '--reverse', '--format=%s', range).split('\n').filter(Boolean)
const highlights = (process.env.HIGHLIGHTS ?? '')
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean)
process.stdout.write(formatReleaseNotes(subjects, highlights))

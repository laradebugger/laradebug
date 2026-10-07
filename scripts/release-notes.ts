// The release notes for the commits since the last tag: run by /release before `npm version`.
// node --experimental-strip-types scripts/release-notes.ts [fromTag]
// HIGHLIGHTS="one per line" fills the Highlights section; without it a placeholder stands there.
import { execFileSync } from 'node:child_process'
import { formatReleaseNotes } from '../src/shared/releaseNotes.ts'

const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim()
const from = process.argv[2] || git('describe', '--tags', '--abbrev=0', '--match', 'v*')
const subjects = git('log', '--reverse', '--format=%s', `${from}..HEAD`).split('\n').filter(Boolean)
const highlights = (process.env.HIGHLIGHTS ?? '')
  .split('\n')
  .map((s) => s.trim())
  .filter(Boolean)
process.stdout.write(formatReleaseNotes(subjects, highlights))

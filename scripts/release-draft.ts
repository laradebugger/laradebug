// Keeps one draft release up to date: the next version and the release notes of every pull
// request merged since the last published release. Run by .github/workflows/release-draft.yml on
// every push to master; locally with DRY_RUN=1 to print the draft instead of saving it:
// DRY_RUN=1 [FROM_TAG=v1.0.0] node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/release-draft.ts
// The Highlights already written in the draft are kept; everything else is rebuilt each time.
import { execFileSync } from 'node:child_process'
import {
  compareVersions,
  composeReleaseBody,
  nextVersion,
  parsePrReleaseNote,
  parseReleaseNotes,
  type NoteEntry
} from '../src/shared/releaseNotes.ts'

const repo = process.env.GITHUB_REPOSITORY || 'laradebugger/laradebug'
const dryRun = process.env.DRY_RUN === '1'

const run = (cmd: string, args: string[], input?: string): string =>
  execFileSync(cmd, args, {
    encoding: 'utf8',
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 1e8
  })
const api = <T>(path: string): T => JSON.parse(run('gh', ['api', path])) as T
const send = (method: string, path: string, body: object): void => {
  run('gh', ['api', '-X', method, path, '--input', '-'], JSON.stringify(body))
}

interface Release {
  id: number
  tag_name: string
  name: string | null
  draft: boolean
  body: string | null
  assets: { id: number }[]
}

// The last published release; with none, every commit counts
// (FROM_TAG overrides it, to try the script on an older range)
let lastTag: string | null = process.env.FROM_TAG || null
if (!lastTag)
  try {
    lastTag = api<Release>(`repos/${repo}/releases/latest`).tag_name
  } catch {
    process.stderr.write('No published release yet: the draft covers every commit.\n')
  }

// Commits since then, oldest first: subject, body and sha
const SEP = '\x1f'
const END = '\x1e'
const log = run('git', [
  'log',
  '--reverse',
  `--format=%H${SEP}%s${SEP}%b${END}`,
  ...(lastTag ? [`${lastTag}..HEAD`] : ['HEAD'])
])
const commits = log
  .split(END)
  .map((c) => c.trim())
  .filter(Boolean)
  .map((c) => {
    const [sha, subject, body] = c.split(SEP)
    return { sha, subject, body: body ?? '' }
  })

// The pull requests those commits came from, in the order they first appear
const prNumbers: number[] = []
for (const c of commits) {
  for (const pr of api<{ number: number; merged_at: string | null }[]>(
    `repos/${repo}/commits/${c.sha}/pulls`
  )) {
    if (pr.merged_at && !prNumbers.includes(pr.number)) prNumbers.push(pr.number)
  }
}

const entries: NoteEntry[] = []
const missing: number[] = []
for (const n of prNumbers) {
  const pr = api<{ body: string | null }>(`repos/${repo}/pulls/${n}`)
  const note = parsePrReleaseNote(pr.body)
  if (!note) missing.push(n)
  else if (!note.none) entries.push(...note.entries)
}

const subjects = commits.map((c) => c.subject)
const drafts = api<Release[]>(`repos/${repo}/releases?per_page=30`).filter((r) => r.draft)
const draft = drafts[0] ?? null
// A version raised by hand in the draft (say to 2.0.0) stays; the commits can only raise it
const computed = nextVersion(
  lastTag ?? '0.0.0',
  subjects,
  commits.map((c) => c.body)
)
// GitHub resets a draft's tag to untagged-… when it is edited without one; the name keeps it
const draftTag = draft?.tag_name?.startsWith('untagged-') ? draft.name : draft?.tag_name
const drafted = draftTag?.replace(/^v/, '') ?? ''
const version =
  /^\d+\.\d+\.\d+$/.test(drafted) && compareVersions(drafted, computed) > 0 ? drafted : computed
const tag = `v${version}`

const highlights = draft ? parseReleaseNotes(version, null, draft.body).highlights : []
const body = composeReleaseBody(highlights, entries)

const summary =
  `${tag}: ${commits.length} commit(s) since ${lastTag ?? 'the start'}, ` +
  `${prNumbers.length} PR(s) (${prNumbers.map((n) => `#${n}`).join(' ') || 'none'}), ` +
  `${entries.length} release note line(s)` +
  (missing.length ? `; without a release note: ${missing.map((n) => `#${n}`).join(' ')}` : '')

// A draft the Release workflow already built waits for someone to publish it: its version,
// notes and files belong together, so it is left alone and later merges go into the next draft
if (draft && draft.assets.length > 0) {
  process.stdout.write(
    `${draft.tag_name} is built and waiting to be published; not changed. ` +
      'Merges since go into the next draft once it is published.\n'
  )
  process.exit(0)
}

if (dryRun) {
  process.stdout.write(
    `${summary}\n${draft ? `would update draft ${draft.id}` : 'would create a draft'}\n\n${body}`
  )
} else {
  if (drafts.length > 1) {
    process.stderr.write(`More than one draft release; updating ${draft!.id} only.\n`)
  }
  const fields = { tag_name: tag, name: tag, body, target_commitish: 'master' }
  if (draft) send('PATCH', `repos/${repo}/releases/${draft.id}`, fields)
  else send('POST', `repos/${repo}/releases`, { ...fields, draft: true })
  process.stdout.write(`${summary}\n${draft ? 'Updated' : 'Created'} the draft.\n`)
}

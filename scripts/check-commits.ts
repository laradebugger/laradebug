// Fails when a pull request's commits or title are not Conventional Commits, or when its
// description has no valid "## Release note" section. Run by CI on PRs:
// node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-commits.ts <base-sha> <head-sha>
// The PR title and description come from PR_TITLE and PR_BODY (env vars, never interpolated into
// a shell command).
import { execFileSync } from 'node:child_process'
import { checkSubjects } from '../src/shared/conventional.ts'
import { releaseNoteProblem } from '../src/shared/releaseNotes.ts'

const [base, head] = process.argv.slice(2)
if (!base || !head) {
  process.stderr.write('usage: check-commits.ts <base-sha> <head-sha>\n')
  process.exit(2)
}

const subjects = execFileSync('git', ['log', '--no-merges', '--format=%s', `${base}..${head}`], {
  encoding: 'utf8'
})
  .split('\n')
  .filter(Boolean)

const problems = checkSubjects(subjects).map((p) => `commit "${p.subject}" ${p.problem}`)
const title = process.env.PR_TITLE
if (title !== undefined) {
  problems.push(...checkSubjects([title]).map((p) => `PR title "${p.subject}" ${p.problem}`))
}

const body = process.env.PR_BODY
if (body !== undefined) {
  const problem = releaseNoteProblem(body)
  if (problem) problems.push(`PR description ${problem}`)
}

if (problems.length) {
  process.stderr.write(
    `${problems.join('\n')}\n\n` +
      'Commits: reword with `git rebase -i`. Title and description: edit them on GitHub.\n' +
      'The description needs a "## Release note" section with lines like "- Fixed: …" for\n' +
      'users (New, Improved or Fixed), or "none" when nothing changes for them.\n'
  )
  process.exit(1)
}
process.stdout.write(
  `${subjects.length} commit(s)${title !== undefined ? ', the title' : ''}${body !== undefined ? ' and the release note' : ''} OK\n`
)

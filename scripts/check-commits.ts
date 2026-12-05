// Fails when a pull request's commits or title are not Conventional Commits. Run by CI on PRs:
// node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/check-commits.ts <base-sha> <head-sha>
// The PR title comes from PR_TITLE (an env var, never interpolated into a shell command).
import { execFileSync } from 'node:child_process'
import { checkSubjects } from '../src/shared/conventional.ts'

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

if (problems.length) {
  process.stderr.write(
    `${problems.join('\n')}\n\nThe release notes are built from commit subjects, so each one needs a type.\n` +
      'Reword with `git rebase -i` (commits) or edit the title on GitHub (PR).\n'
  )
  process.exit(1)
}
process.stdout.write(
  `${subjects.length} commit(s)${title !== undefined ? ' and the title' : ''} OK\n`
)

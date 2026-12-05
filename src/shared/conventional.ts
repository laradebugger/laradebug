/**
 * Conventional Commits as this repo writes them: `type(scope)!: summary`. CI checks every commit
 * of a pull request and its title (`scripts/check-commits.ts`), because the release notes are
 * built from commit subjects (`releaseNotes.ts`: feat → New, fix → Fixed).
 */
export const COMMIT_TYPES = [
  'feat',
  'fix',
  'docs',
  'style',
  'refactor',
  'perf',
  'test',
  'build',
  'ci',
  'chore',
  'revert',
  'release'
] as const

const SUBJECT = /^([a-z]+)(\(([^()\s][^()]*)\))?(!)?: (\S.*)$/

/** Why a subject is not a Conventional Commit, or null when it is. */
export function subjectProblem(subject: string): string | null {
  const s = subject.trim()
  if (!s) return 'is empty'
  // What `git revert` writes by default is fine too
  if (/^Revert ".+"$/.test(s)) return null
  const m = SUBJECT.exec(s)
  if (!m) return 'should look like "type(scope): summary", for example "fix(editor): …"'
  const type = m[1]
  if (!(COMMIT_TYPES as readonly string[]).includes(type)) {
    return `has type "${type}"; use one of ${COMMIT_TYPES.join(', ')}`
  }
  return null
}

export interface SubjectReport {
  subject: string
  problem: string
}

/** Every subject that is not a Conventional Commit, with the reason. */
export function checkSubjects(subjects: string[]): SubjectReport[] {
  const out: SubjectReport[] = []
  for (const subject of subjects) {
    const problem = subjectProblem(subject)
    if (problem) out.push({ subject, problem })
  }
  return out
}

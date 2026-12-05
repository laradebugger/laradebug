import { describe, it, expect } from 'vitest'
import { subjectProblem, checkSubjects } from '../conventional'

describe('Conventional Commit subjects', () => {
  it('accepts the shapes this repo uses', () => {
    for (const s of [
      'feat: one line',
      'fix(editor): ⌘⇧O focuses the output',
      'feat(output)!: a breaking change',
      'docs(release): notes for v1.0.0',
      'release: 1.0.0',
      'chore(deps): bump',
      'ci: one electron-builder run',
      'Revert "feat: something"'
    ]) {
      expect(subjectProblem(s), s).toBeNull()
    }
  })

  it('refuses subjects without a type, with an unknown type or a bad shape', () => {
    expect(subjectProblem('Fix the build')).toMatch(/type\(scope\): summary/)
    expect(subjectProblem('feature: x')).toMatch(/has type "feature"/)
    expect(subjectProblem('Feat: x')).toMatch(/type\(scope\): summary/)
    expect(subjectProblem('fix:no space')).not.toBeNull()
    expect(subjectProblem('fix(): empty scope')).not.toBeNull()
    expect(subjectProblem('fix: ')).not.toBeNull()
    expect(subjectProblem('')).toBe('is empty')
  })

  it('lists only the subjects that fail, with the reason', () => {
    expect(checkSubjects(['feat: a', 'WIP', 'fix(x): b'])).toEqual([
      { subject: 'WIP', problem: expect.stringContaining('type(scope): summary') }
    ])
  })
})

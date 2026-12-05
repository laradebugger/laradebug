import { describe, it, expect } from 'vitest'
import {
  parseReleaseNotes,
  parsePrReleaseNote,
  releaseNoteProblem,
  composeReleaseBody,
  nextVersion,
  compareVersions,
  notesText,
  HIGHLIGHTS_PLACEHOLDER
} from '../releaseNotes'

const pr = (note: string) =>
  `## What and why\n\nSomething.\n\n## Release note\n\n<!-- hint -->\n${note}\n\n## How you tested it\n\n- [x] npm test\n`

describe('parsePrReleaseNote', () => {
  it('reads New, Improved and Fixed lines in order', () => {
    expect(
      parsePrReleaseNote(
        pr('- New: Tables in the output\n- fixed: a crash on start\n- Improved:  faster search ')
      )
    ).toEqual({
      none: false,
      entries: [
        { kind: 'new', text: 'Tables in the output' },
        { kind: 'fixed', text: 'a crash on start' },
        { kind: 'improved', text: 'faster search' }
      ]
    })
  })

  it('takes none in its usual spellings', () => {
    for (const n of ['none', 'None', '- none', '`none`', 'none.']) {
      expect(parsePrReleaseNote(pr(n)), n).toEqual({ none: true })
    }
  })

  it('is null without the section, with only the hint, or with no valid line', () => {
    expect(parsePrReleaseNote('## What and why\n\nx')).toBeNull()
    expect(parsePrReleaseNote(pr(''))).toBeNull()
    expect(parsePrReleaseNote(pr('Fixed a crash'))).toBeNull()
    expect(parsePrReleaseNote(null)).toBeNull()
  })

  it('also reads "## Release notes" and stops at the next heading', () => {
    const body = '## Release notes\n- New: one\n## Other\n- New: not this'
    expect(parsePrReleaseNote(body)).toEqual({
      none: false,
      entries: [{ kind: 'new', text: 'one' }]
    })
  })
})

describe('releaseNoteProblem', () => {
  it('passes a valid section or none', () => {
    expect(releaseNoteProblem(pr('- Fixed: a crash'))).toBeNull()
    expect(releaseNoteProblem(pr('none'))).toBeNull()
  })

  it('names what is missing or wrong', () => {
    expect(releaseNoteProblem('## What and why\n\nx')).toMatch(/no "## Release note" section/)
    expect(releaseNoteProblem(pr(''))).toMatch(/empty/)
    expect(releaseNoteProblem(pr('Fixed a crash'))).toMatch(/needs lines like/)
    expect(releaseNoteProblem(pr('- Fixed: a crash\nand more words'))).toMatch(
      /not "- New: …".*and more words/
    )
  })
})

describe('composeReleaseBody', () => {
  it('writes Highlights, then New, Improved and Fixed, leaving out empty groups', () => {
    expect(
      composeReleaseBody(
        ['Tables in the output'],
        [
          { kind: 'fixed', text: 'a crash' },
          { kind: 'new', text: 'tables' },
          { kind: 'fixed', text: 'another' }
        ]
      )
    ).toBe(
      [
        '## Highlights',
        '- Tables in the output',
        '',
        '## New',
        '- tables',
        '',
        '## Fixed',
        '- a crash',
        '- another',
        ''
      ].join('\n')
    )
  })

  it('leaves the placeholder when there are no highlights, and the app never shows it', () => {
    const body = composeReleaseBody([], [{ kind: 'improved', text: 'faster' }])
    expect(body.startsWith(`## Highlights\n- ${HIGHLIGHTS_PLACEHOLDER}\n`)).toBe(true)
    const read = parseReleaseNotes('1.1.0', null, body)
    expect(read.highlights).toEqual([])
    expect(read.improved).toEqual([{ scope: null, text: 'faster' }])
  })
})

describe('nextVersion', () => {
  it('bumps patch for fixes and other changes, minor for feat, major when breaking', () => {
    expect(nextVersion('v1.0.1', ['fix: a', 'chore: b'])).toBe('1.0.2')
    expect(nextVersion('1.0.1', ['docs: a'])).toBe('1.0.2')
    expect(nextVersion('1.0.1', ['fix: a', 'feat(output): b'])).toBe('1.1.0')
    expect(nextVersion('1.4.2', ['feat(ui)!: new modal'])).toBe('2.0.0')
    expect(nextVersion('1.4.2', ['fix: a'], ['BREAKING CHANGE: settings moved'])).toBe('2.0.0')
  })
})

describe('parseReleaseNotes', () => {
  it('reads the four sections', () => {
    const body =
      '## Highlights\n- One line\n\n## New\n- **x** a\n\n## Improved\n- c\n\n## Fixed\n- b\n'
    expect(parseReleaseNotes('0.0.28', '2026-10-07T00:00:00Z', body)).toEqual({
      version: '0.0.28',
      date: '2026-10-07T00:00:00Z',
      highlights: ['One line'],
      added: [{ scope: 'x', text: 'a' }],
      improved: [{ scope: null, text: 'c' }],
      fixed: [{ scope: null, text: 'b' }],
      text: null
    })
  })

  it('a body without the sections keeps its text; an empty one is null', () => {
    expect(parseReleaseNotes('0.0.26', null, 'Some notes\nline two').text).toBe(
      'Some notes\nline two'
    )
    expect(parseReleaseNotes('0.0.26', null, '').text).toBeNull()
    expect(parseReleaseNotes('0.0.26', null, undefined).highlights).toEqual([])
  })

  it('keeps markup in a line as text', () => {
    const r = parseReleaseNotes('1', null, '## Highlights\n- <script>x</script> & **b**\n')
    expect(r.highlights).toEqual(['<script>x</script> & **b**'])
  })

  it('keeps an escaped leading bold unscoped', () => {
    const notes = parseReleaseNotes('1.0.0', null, '## Fixed\n- \\**Cmd+R** runs again\n')
    expect(notes.fixed).toEqual([{ scope: null, text: '**Cmd+R** runs again' }])
  })
})

describe('compareVersions', () => {
  it('orders numerically, ignoring a leading v', () => {
    expect(compareVersions('0.0.10', '0.0.9')).toBe(1)
    expect(compareVersions('v0.0.27', '0.0.27')).toBe(0)
    expect(compareVersions('0.1.0', '0.0.99')).toBe(1)
    expect(compareVersions('0.0.1', '0.0.2')).toBe(-1)
  })
})

describe('notesText', () => {
  it("reads the updater's notes as a string or a list per version", () => {
    expect(notesText('## New\n- x')).toBe('## New\n- x')
    expect(notesText([{ version: '1', note: 'a' }, { version: '2', note: null }, 'junk'])).toBe(
      'a\n\n\n\n'
    )
    expect(notesText(undefined)).toBe('')
  })
})

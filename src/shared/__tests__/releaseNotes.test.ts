import { describe, it, expect } from 'vitest'
import { formatReleaseNotes, parseReleaseNotes, compareVersions, notesText } from '../releaseNotes'

describe('formatReleaseNotes', () => {
  const subjects = [
    'feat(snippets): the Snippets tab with both scopes',
    'fix(ui): load the projects at start',
    'docs: snippets plan',
    'feat: one way to open a project',
    'release: 0.0.27',
    'Merge branch x',
    'refactor(ai): split chat',
    'fix: a fix without scope'
  ]

  it('groups feat under New and fix under Fixed, oldest first, scopes in bold', () => {
    expect(formatReleaseNotes(subjects, ['Snippets per project'])).toBe(
      [
        '## Highlights',
        '- Snippets per project',
        '',
        '## New',
        '- **snippets** the Snippets tab with both scopes',
        '- one way to open a project',
        '',
        '## Fixed',
        '- **ui** load the projects at start',
        '- a fix without scope',
        ''
      ].join('\n')
    )
  })

  it('without highlights leaves a placeholder to fill', () => {
    expect(formatReleaseNotes([]).startsWith('## Highlights\n- (write 3–6 highlights)\n')).toBe(
      true
    )
  })

  it('a breaking marker still counts (feat!: …)', () => {
    expect(formatReleaseNotes(['feat(ui)!: new modal'])).toContain('- **ui** new modal')
  })
})

describe('parseReleaseNotes', () => {
  it('reads the three sections', () => {
    const body = formatReleaseNotes(['feat(x): a', 'fix: b'], ['One line'])
    expect(parseReleaseNotes('0.0.28', '2026-10-07T00:00:00Z', body)).toEqual({
      version: '0.0.28',
      date: '2026-10-07T00:00:00Z',
      highlights: ['One line'],
      added: [{ scope: 'x', text: 'a' }],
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
})

describe('compareVersions', () => {
  it('orders numerically, ignoring a leading v', () => {
    expect(compareVersions('0.0.10', '0.0.9')).toBe(1)
    expect(compareVersions('v0.0.27', '0.0.27')).toBe(0)
    expect(compareVersions('0.1.0', '0.0.99')).toBe(1)
    expect(compareVersions('0.0.1', '0.0.2')).toBe(-1)
  })
})

describe('deferred fixes', () => {
  it('never reads the highlights placeholder back as a highlight', () => {
    const body = formatReleaseNotes(['fix: a thing'])
    expect(body).toContain('(write 3–6 highlights)')
    expect(parseReleaseNotes('1.0.0', null, body).highlights).toEqual([])
  })
  it('keeps a scope-less subject that starts with bold text unscoped', () => {
    const body = formatReleaseNotes([
      'fix: **Cmd+R** runs again',
      'fix(ui): **bold** in a scoped one'
    ])
    const notes = parseReleaseNotes('1.0.0', null, body)
    expect(notes.fixed).toEqual([
      { scope: null, text: '**Cmd+R** runs again' },
      { scope: 'ui', text: '**bold** in a scoped one' }
    ])
  })
  it("reads the updater's notes as a string or a list per version", () => {
    expect(notesText('## New\n- x')).toBe('## New\n- x')
    expect(notesText([{ version: '1', note: 'a' }, { version: '2', note: null }, 'junk'])).toBe(
      'a\n\n\n\n'
    )
    expect(notesText(undefined)).toBe('')
  })
})

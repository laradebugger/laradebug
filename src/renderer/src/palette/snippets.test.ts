import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { snippetsProvider } from './snippets'
import { useProjectStore } from '../stores/projectStore'

const code: Record<string, string> = {
  'project:deployments/failed-deployments':
    "<?php\n$failed = Deployment::where('status', ${1:'failed'})\n    ->where('created_at', '>=', now()->sub${2:Week}())\n    ->with('site.server')->get();",
  'project:/retry-last': 'Deployment::failed()->latest()->first()->retry();',
  'global:/enable-query-log': 'DB::enableQueryLog(); // deployments too'
}
const listings = {
  project: {
    folders: [{ scope: 'project', slug: 'deployments', name: 'Deployments' }],
    snippets: [
      {
        scope: 'project',
        projectId: 'p1',
        folder: 'deployments',
        slug: 'failed-deployments',
        name: 'Failed deployments',
        firstLine: '$failed = …',
        fields: 2
      },
      {
        scope: 'project',
        projectId: 'p1',
        folder: null,
        slug: 'retry-last',
        name: 'Retry last',
        firstLine: 'Deployment::failed()',
        fields: 0
      }
    ]
  },
  global: {
    folders: [],
    snippets: [
      {
        scope: 'global',
        folder: null,
        slug: 'enable-query-log',
        name: 'Enable query log',
        firstLine: 'DB::enableQueryLog();',
        fields: 0
      }
    ]
  }
}
const deps = { insertSnippet: vi.fn(), runSnippetCode: vi.fn(), openSnippet: vi.fn() }
const signal = new AbortController().signal

describe('snippets provider', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = {
      snippetsList: vi.fn(async (scope: 'project' | 'global') => listings[scope]),
      snippetsRead: vi.fn(
        async (r: { scope: string; folder: string | null; slug: string }) =>
          code[`${r.scope}:${r.folder ?? ''}/${r.slug}`] ?? ''
      )
    } as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'deployer', path: '/d', lastOpened: '' }]
    projects.activeProjectId = 'p1'
  })

  it('groups This project · <Folder> before Everywhere', async () => {
    const items = await snippetsProvider(deps).search('', signal)
    expect(items.map((i) => [i.section, i.title])).toEqual([
      ['This project · Deployments', 'Failed deployments'],
      ['This project', 'Retry last'],
      ['Everywhere', 'Enable query log']
    ])
  })

  it('keeps each folder under one heading when the listing interleaves folders', async () => {
    const snip = (folder: string | null, slug: string) => ({
      scope: 'project',
      projectId: 'p1',
      folder,
      slug,
      name: slug,
      firstLine: '',
      fields: 0
    })
    const api = window.electronAPI as unknown as { snippetsList: ReturnType<typeof vi.fn> }
    api.snippetsList.mockImplementation(async (scope: string) =>
      scope === 'project'
        ? {
            folders: [],
            snippets: [
              snip('users', 'b'),
              snip('deploys', 'a'),
              snip('users', 'a'),
              snip(null, 'z')
            ]
          }
        : { folders: [], snippets: [] }
    )
    const items = await snippetsProvider(deps).search('', signal)
    expect(items.map((i) => i.section)).toEqual([
      'This project · Deploys',
      'This project · Users',
      'This project · Users',
      'This project'
    ])
  })

  it('matches name and folder; a code-only match says so', async () => {
    const p = snippetsProvider(deps)
    const failed = await p.search('failed dep', signal)
    expect(failed.map((i) => [i.title, i.subtitle])).toEqual([
      ['Failed deployments', undefined],
      ['Retry last', 'matches the code']
    ])
    const deploy = await p.search('deployments', signal)
    expect(deploy.map((i) => i.title)).toEqual(['Failed deployments', 'Enable query log'])
    expect(deploy[1].subtitle).toBe('matches the code')
    expect(deploy[0].subtitle).toBeUndefined()
  })

  it('carries a 3-line preview without the open tag, and the line count', async () => {
    const [first] = await snippetsProvider(deps).search('failed dep', signal)
    expect(first.preview?.split('\n')).toHaveLength(3)
    expect(first.preview?.startsWith('$failed = Deployment::where')).toBe(true)
    expect(first.hint).toBe('3 lines')
  })

  it('↵ inserts with fields, ⌘↵ runs with defaults, ⌥↵ opens the tab', async () => {
    const p = snippetsProvider(deps)
    const [item] = await p.search('failed dep', signal)
    await p.select(item, { alt: false, meta: false })
    expect(deps.insertSnippet).toHaveBeenCalledWith(expect.stringContaining("${1:'failed'}"))
    expect(deps.insertSnippet.mock.calls[0][0].startsWith('<?php')).toBe(false)
    await p.select(item, { alt: false, meta: true })
    expect(deps.runSnippetCode).toHaveBeenCalledWith(
      expect.stringContaining("${1:'failed'}"),
      'Failed deployments'
    )
    await p.select(item, { alt: true, meta: false })
    expect(deps.openSnippet).toHaveBeenCalledWith({
      scope: 'project',
      projectId: 'p1',
      folder: 'deployments',
      slug: 'failed-deployments'
    })
  })
})

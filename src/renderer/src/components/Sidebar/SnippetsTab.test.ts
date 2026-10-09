import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import SnippetsTab from './SnippetsTab.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useConfirm } from '../../composables/useConfirm'
import { useNoticeStore } from '../../stores/noticeStore'
import type { SnippetEntry, SnippetListing } from '@shared/types'

const entry = (over: Partial<SnippetEntry>): SnippetEntry => ({
  scope: 'project',
  projectId: 'p1',
  folder: null,
  slug: 'x',
  name: 'X',
  firstLine: 'x();',
  fields: 0,
  ...over
})
const projectListing: SnippetListing = {
  folders: [{ scope: 'project', slug: 'deployments', name: 'Deployments' }],
  snippets: [
    entry({
      folder: 'deployments',
      slug: 'failed-deployments',
      name: 'Failed deployments',
      firstLine: "Deployment::where('status', ${1:'failed'})",
      fields: 2
    }),
    entry({ slug: 'server-health', name: 'Server health', firstLine: 'Server::with()' })
  ]
}
const globalListing: SnippetListing = {
  folders: [],
  snippets: [
    entry({
      scope: 'global',
      projectId: undefined,
      slug: 'enable-query-log',
      name: 'Enable query log',
      firstLine: 'DB::enableQueryLog();'
    })
  ]
}

const listeners: Record<string, (...a: unknown[]) => void> = {}
const watchers: ((...a: unknown[]) => void)[] = []
const api = {
  snippetsList: vi.fn(),
  snippetsRead: vi.fn(),
  snippetsWrite: vi.fn(),
  snippetsRename: vi.fn(),
  snippetsMove: vi.fn(),
  snippetsCopy: vi.fn(),
  snippetsTrash: vi.fn(),
  snippetsCreateFolder: vi.fn(),
  snippetsRenameFolder: vi.fn(),
  snippetsReveal: vi.fn(),
  watcherStart: vi.fn(async () => ({ success: true })),
  watcherStop: vi.fn(async () => ({ success: true })),
  gitInitialize: vi.fn(async () => ({ isRepo: false, branch: null, files: {} })),
  gitCleanup: vi.fn(async () => {}),
  onWatcherFileChange: (cb: (...a: unknown[]) => void) => {
    watchers.push(cb)
    return () => {}
  },
  onSnippetsConverted: (cb: (...a: unknown[]) => void) => {
    listeners.converted = cb
    return () => {}
  }
}

function setup(withProject = true) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  vi.clearAllMocks()
  window.electronAPI = api as never
  api.snippetsList.mockImplementation(async (scope: string) =>
    scope === 'project' ? projectListing : globalListing
  )
  api.snippetsRead.mockResolvedValue("Deployment::where('status', ${1:'failed'});")
  for (const k of [
    'snippetsWrite',
    'snippetsTrash',
    'snippetsCreateFolder',
    'snippetsRenameFolder'
  ]) {
    ;(api as unknown as Record<string, ReturnType<typeof vi.fn>>)[k].mockResolvedValue(undefined)
  }
  api.snippetsRename.mockImplementation(async (ref, slug) => ({ ...ref, slug }))
  api.snippetsMove.mockImplementation(async (ref, folder) => ({ ...ref, folder }))
  api.snippetsCopy.mockImplementation(async (ref, scope) => ({ ...ref, scope }))
  if (withProject) {
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'deployer', path: '/sites/deployer', lastOpened: '' }]
    projects.activeProjectId = 'p1'
  }
  return mount(SnippetsTab, { attachTo: '#app' })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-test="snippet-row"]')]
const rowNamed = (name: string) => rows().find((r) => r.textContent?.includes(name))!
async function typeInto(sel: string, text: string, key = 'Enter') {
  const input = q(sel) as HTMLInputElement
  input.value = text
  input.dispatchEvent(new Event('input'))
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  await flushPromises()
}

describe('SnippetsTab', () => {
  beforeEach(() => {
    for (const k of Object.keys(listeners)) delete listeners[k]
    watchers.length = 0
  })

  it('shows This project (with its folder chip) before Everywhere', async () => {
    setup()
    await flushPromises()
    const sections = [...document.querySelectorAll('[data-test="snippet-section"]')].map((s) =>
      s.textContent?.replace(/\s+/g, ' ').trim()
    )
    expect(sections[0]).toContain('This project')
    expect(sections[0]).toContain('.laradebug/snippets')
    expect(sections[1]).toContain('Everywhere')
  })

  it('without a project, only Everywhere', async () => {
    setup(false)
    await flushPromises()
    const sections = document.querySelectorAll('[data-test="snippet-section"]')
    expect(sections).toHaveLength(1)
    expect(sections[0].textContent).toContain('Everywhere')
    expect(api.snippetsList).toHaveBeenCalledTimes(1)
  })

  it('a row shows its name, its fields and its first line; folders collapse', async () => {
    setup()
    await flushPromises()
    const row = rowNamed('Failed deployments')
    expect(row.textContent).toContain('2 fields')
    expect(row.textContent).toContain("Deployment::where('status'")
    q('[data-test="snippet-folder"]')!.click()
    await flushPromises()
    expect(rows().some((r) => r.textContent?.includes('Failed deployments'))).toBe(false)
  })

  it('the filter matches the name, the folder and the code', async () => {
    setup()
    await flushPromises()
    await typeInto('[data-test="snippet-filter"]', 'query', 'a')
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Enable query log')])
    await typeInto('[data-test="snippet-filter"]', 'deployments', 'a')
    expect(rows()).toHaveLength(1)
    await typeInto('[data-test="snippet-filter"]', 'Server::with', 'a')
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Server health')])
  })

  it('a click opens the snippet tab; Insert and Run hand it on', async () => {
    const w = setup()
    await flushPromises()
    const files = useFileStore()
    const open = vi.spyOn(files, 'openSnippet').mockResolvedValue()
    // Insert / Run / ⋯ sit over the row's text: their group has a fill, so the text does not show through
    const overlay = (
      rowNamed('Failed deployments').querySelector('[data-test="snippet-insert"]') as HTMLElement
    ).parentElement!
    expect(overlay.classList.contains('theme-bg-tertiary')).toBe(true)
    rowNamed('Failed deployments').click()
    await flushPromises()
    expect(open).toHaveBeenCalledWith(
      expect.objectContaining({
        scope: 'project',
        folder: 'deployments',
        slug: 'failed-deployments'
      })
    )
    ;(
      rowNamed('Failed deployments').querySelector('[data-test="snippet-insert"]') as HTMLElement
    ).click()
    await flushPromises()
    expect(w.emitted('insert')?.[0]).toEqual(["Deployment::where('status', ${1:'failed'});"])
    ;(
      rowNamed('Failed deployments').querySelector('[data-test="snippet-run"]') as HTMLElement
    ).click()
    expect(w.emitted('run')?.[0]?.[0]).toMatchObject({ slug: 'failed-deployments' })
  })

  it('⋯ renames, copies to the other scope, and deletes after confirming', async () => {
    setup()
    await flushPromises()
    const more = () =>
      (rowNamed('Server health').querySelector('[data-test="snippet-more"]') as HTMLElement).click()
    more()
    await flushPromises()
    q('[data-test="menu-rename"]')!.click()
    await flushPromises()
    await typeInto('[data-test="name-input"]', 'Health check')
    expect(api.snippetsRename).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'server-health' }),
      'health-check'
    )
    more()
    await flushPromises()
    q('[data-test="menu-copy"]')!.click()
    await flushPromises()
    expect(api.snippetsCopy).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'server-health' }),
      'global',
      'p1'
    )
    more()
    await flushPromises()
    q('[data-test="menu-delete"]')!.click()
    await flushPromises()
    expect(api.snippetsTrash).not.toHaveBeenCalled()
    useConfirm().answer(true)
    await flushPromises()
    expect(api.snippetsTrash).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'server-health' })
    )
  })

  function drop(target: HTMLElement, ref: object, altKey = false) {
    const e = new Event('drop', { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: unknown
      altKey: boolean
    }
    e.dataTransfer = { getData: () => JSON.stringify(ref) }
    e.altKey = altKey
    target.dispatchEvent(e)
  }

  it('a drop on a folder moves; another section or ⌥ copies, into the folder it lands on; a clash says so', async () => {
    setup()
    await flushPromises()
    const ref = { scope: 'project', projectId: 'p1', folder: null, slug: 'server-health' }
    drop(q('[data-test="snippet-folder"]')!, ref)
    await flushPromises()
    expect(api.snippetsMove).toHaveBeenCalledWith(ref, 'deployments')
    const everywhere = document.querySelectorAll<HTMLElement>('[data-test="snippet-section"]')[1]
    drop(everywhere, ref, true)
    await flushPromises()
    expect(api.snippetsCopy).toHaveBeenCalledWith(ref, 'global', 'p1', null)
    // ⌥ on a folder of the same section copies into that folder
    drop(q('[data-test="snippet-folder"]')!, ref, true)
    await flushPromises()
    expect(api.snippetsCopy).toHaveBeenLastCalledWith(ref, 'project', 'p1', 'deployments')
    // a global snippet dropped on a project folder lands in that folder, not its old folder name
    const globalRef = { scope: 'global', folder: 'tools', slug: 'ping' }
    drop(q('[data-test="snippet-folder"]')!, globalRef)
    await flushPromises()
    expect(api.snippetsCopy).toHaveBeenLastCalledWith(globalRef, 'project', 'p1', 'deployments')
    api.snippetsMove.mockRejectedValueOnce(new Error('… Error: exists: /x'))
    drop(q('[data-test="snippet-folder"]')!, ref)
    await flushPromises()
    expect(useNoticeStore().notices.at(-1)?.message).toBe('A snippet with that name exists')
  })

  it('+ makes a new snippet (opened as a tab) or a new folder', async () => {
    setup()
    await flushPromises()
    const open = vi.spyOn(useFileStore(), 'openSnippet').mockResolvedValue()
    q('[data-test="snippet-new"]')!.click()
    await flushPromises()
    q('[data-test="menu-new-snippet-project"]')!.click()
    await flushPromises()
    await typeInto('[data-test="name-input"]', 'Fresh user')
    expect(api.snippetsWrite).toHaveBeenCalledWith(
      { scope: 'project', projectId: 'p1', folder: null, slug: 'fresh-user' },
      '',
      true
    )
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ slug: 'fresh-user' }))
    q('[data-test="snippet-new"]')!.click()
    await flushPromises()
    q('[data-test="menu-new-folder-global"]')!.click()
    await flushPromises()
    await typeInto('[data-test="name-input"]', 'Queue')
    expect(api.snippetsCreateFolder).toHaveBeenCalledWith('global', 'queue', undefined)
  })

  it('refreshes on mount, on a change under .laradebug/snippets, and after the conversion', async () => {
    setup()
    await flushPromises()
    const n = api.snippetsList.mock.calls.length
    watchers.forEach((cb) =>
      cb('/sites/deployer', { type: 'change', path: '/sites/deployer/app/User.php' })
    )
    await flushPromises()
    expect(api.snippetsList.mock.calls.length).toBe(n)
    watchers.forEach((cb) =>
      cb('/sites/deployer', { type: 'change', path: '/sites/deployer/.laradebug/snippets/x.php' })
    )
    await flushPromises()
    expect(api.snippetsList.mock.calls.length).toBeGreaterThan(n)
    const m = api.snippetsList.mock.calls.length
    listeners.converted(3)
    await flushPromises()
    expect(api.snippetsList.mock.calls.length).toBeGreaterThan(m)
  })
  it('keeps the project watched while it shows, so a change on disk reaches it', async () => {
    const w = setup()
    await flushPromises()
    expect(api.watcherStart).toHaveBeenCalledWith('/sites/deployer')
    w.unmount()
    await flushPromises()
    expect(api.watcherStop).toHaveBeenCalledWith('/sites/deployer')
  })
  it('+ asks where: this project or everywhere, for a snippet and for a folder', async () => {
    setup()
    await flushPromises()
    q('[data-test="snippet-new"]')!.click()
    await flushPromises()
    for (const id of [
      'menu-new-snippet-project',
      'menu-new-snippet-global',
      'menu-new-folder-project',
      'menu-new-folder-global'
    ]) {
      expect(q(`[data-test="${id}"]`)).not.toBeNull()
    }
    q('[data-test="menu-new-snippet-global"]')!.click()
    await flushPromises()
    vi.spyOn(useFileStore(), 'openSnippet').mockResolvedValue()
    await typeInto('[data-test="name-input"]', 'Benchmark')
    expect(api.snippetsWrite).toHaveBeenCalledWith(
      { scope: 'global', folder: null, slug: 'benchmark' },
      '',
      true
    )
  })

  it('a folder can be renamed, and deleted after confirming', async () => {
    setup()
    await flushPromises()
    const more = () => (q('[data-test="folder-more"]') as HTMLElement).click()
    more()
    await flushPromises()
    q('[data-test="menu-folder-rename"]')!.click()
    await flushPromises()
    await typeInto('[data-test="name-input"]', 'Deploys')
    expect(api.snippetsRenameFolder).toHaveBeenCalledWith('project', 'deployments', 'deploys', 'p1')
    more()
    await flushPromises()
    q('[data-test="menu-folder-delete"]')!.click()
    await flushPromises()
    expect(api.snippetsTrash).not.toHaveBeenCalled()
    useConfirm().answer(true)
    await flushPromises()
    expect(api.snippetsTrash).toHaveBeenCalledWith({
      scope: 'project',
      projectId: 'p1',
      folder: 'deployments'
    })
  })
})

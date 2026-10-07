import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import Welcome from './Welcome.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useConfirm } from '../../composables/useConfirm'
import type { Project, RunHistoryEntry } from '@shared/types'

const api = {
  gitBranch: vi.fn(),
  projectExists: vi.fn(),
  getRunHistory: vi.fn(),
  showInFinder: vi.fn(),
  getPathForFile: vi.fn(),
  removeProject: vi.fn(),
  projectIcon: vi.fn()
}
let openProject: ReturnType<typeof vi.fn>
let addFolder: ReturnType<typeof vi.fn>
let selectProject: ReturnType<typeof vi.fn>

const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString()
const P = (id: string, h: number, extra: Partial<Project> = {}): Project => ({
  id,
  name: id,
  path: `/sites/${id}`,
  lastOpened: hoursAgo(h),
  ...extra
})
const run = (code: string, error = false): RunHistoryEntry =>
  ({
    id: code,
    runId: code,
    source: { kind: 'user' },
    code,
    output: '',
    outputFormat: 'text',
    timestamp: hoursAgo(1),
    summary: {
      status: error ? 'error' : 'ok',
      results: 1,
      queries: 0,
      requests: 0,
      warnings: 0,
      ms: 1
    }
  }) as RunHistoryEntry

function setup(projects: Project[]) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  window.electronAPI = new Proxy(api, {
    get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {})
  }) as never
  const store = useProjectStore()
  store.projects = projects
  store.activeProjectId = null
  openProject = vi.fn(async () => true)
  addFolder = vi.fn(async () => true)
  selectProject = vi.fn(async () => {})
  store.openProject = openProject as never
  store.addFolder = addFolder as never
  store.selectProject = selectProject as never
  return mount(Welcome, { attachTo: '#app' })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]
const key = (k: string) =>
  q('[role="listbox"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))

const deployer = P('deployer', 0.2, {
  docker: { executionMode: 'sail' },
  laravelVersion: '12.42.0',
  phpVersion: '8.4.22',
  sshConfigs: [
    { id: 'r1', host: 'h', user: 'u', environment: 'production' },
    { id: 'r2', host: 'h2', user: 'u', environment: 'staging' }
  ] as never
})

describe('Welcome', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    api.gitBranch.mockResolvedValue('main')
    api.projectExists.mockResolvedValue(true)
    api.getRunHistory.mockResolvedValue([])
    api.projectIcon.mockResolvedValue(null)
  })

  it('selects the newest project and shows its detail', async () => {
    setup([P('shop', 30), deployer, P('intranet', 80)])
    await flushPromises()
    expect(options().map((o) => o.textContent?.includes('deployer'))).toEqual([true, false, false])
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    expect(q('[data-test="preview-name"]')?.textContent).toBe('deployer')
    expect(q('[data-test="tile-runs-on"]')?.textContent).toContain('Sail')
    expect(q('[data-test="tile-versions"]')?.textContent).toContain('12.42.0 · PHP 8.4.22')
    const remotes = q('[data-test="tile-remotes"]')?.textContent?.toLowerCase() ?? ''
    expect(remotes).toContain('prod')
    expect(remotes).toContain('stag')
  })

  it('↑↓ move the selection and ↵ opens it', async () => {
    setup([deployer, P('shop', 30)])
    await flushPromises()
    key('ArrowDown')
    await flushPromises()
    expect(options()[1].getAttribute('aria-selected')).toBe('true')
    key('Enter')
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('shop')
  })

  it('double-click opens', async () => {
    setup([deployer, P('shop', 30)])
    await flushPromises()
    options()[1].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('shop')
  })

  it('shows the branch, or — when there is none', async () => {
    setup([deployer, P('shop', 30)])
    await flushPromises()
    expect(q('[data-test="tile-branch"]')?.textContent).toContain('main')
    api.gitBranch.mockResolvedValue(null)
    key('ArrowDown')
    await new Promise((r) => setTimeout(r, 120)) // ↑↓ settles before it looks up
    await flushPromises()
    expect(q('[data-test="tile-branch"]')?.textContent).toContain('—')
  })

  it('last runs: three, failed in red, with when they ran', async () => {
    // midday: an hour ago is still today (just after midnight it reads "yesterday")
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 8, 12, 0))
    onTestFinished(() => {
      vi.useRealTimers()
    })
    api.getRunHistory.mockResolvedValue([
      run('Site::count()'),
      run('dispatch(new Sync)', true),
      run('a'),
      run('b'),
      run('c')
    ])
    setup([deployer])
    await flushPromises()
    const rows = [...document.querySelectorAll<HTMLElement>('[data-test="last-run"]')]
    expect(rows).toHaveLength(3)
    expect(rows[0].textContent).toContain('Site::count()')
    expect(rows[0].textContent).toContain('1 h ago')
    expect(rows[1].querySelector('.text-error')).not.toBeNull()
  })

  it('no history says No runs yet', async () => {
    setup([deployer])
    await flushPromises()
    expect(document.body.textContent).toContain('No runs yet')
  })

  it('remove asks, then calls removeProject only', async () => {
    setup([deployer, P('shop', 30)])
    await flushPromises()
    const store = useProjectStore()
    const remove = vi.fn(async () => {})
    store.removeProject = remove as never
    q('[data-test="welcome-remove"]')!.click()
    await flushPromises()
    expect(remove).not.toHaveBeenCalled()
    const confirm = useConfirm()
    expect(confirm.current.value?.message).toContain('not touched')
    confirm.answer(true)
    await flushPromises()
    expect(remove).toHaveBeenCalledWith('deployer')
    expect(openProject).not.toHaveBeenCalled()
  })

  it('a missing folder disables Open and says folder not found', async () => {
    api.projectExists.mockResolvedValue(false)
    setup([deployer])
    await flushPromises()
    expect((q('[data-test="welcome-open"]') as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).toContain('folder not found')
    key('Enter')
    await flushPromises()
    expect(openProject).not.toHaveBeenCalled()
  })

  it('looks up only the selected project', async () => {
    const many = Array.from({ length: 50 }, (_, i) => P(`p${i}`, i + 1))
    setup(many)
    await flushPromises()
    expect(api.gitBranch).toHaveBeenCalledTimes(1)
    expect(api.gitBranch).toHaveBeenCalledWith('/sites/p0')
    expect(api.projectExists).toHaveBeenCalledTimes(1)
    expect(api.getRunHistory).toHaveBeenCalledTimes(1)
    key('ArrowDown')
    await new Promise((r) => setTimeout(r, 120)) // ↑↓ settles before it looks up
    await flushPromises()
    expect(api.gitBranch).toHaveBeenCalledTimes(2)
    expect(api.gitBranch).toHaveBeenLastCalledWith('/sites/p1')
  })

  it('shows the first-run page without projects', async () => {
    setup([])
    await flushPromises()
    expect(document.body.textContent).toContain('Open a Laravel project')
    q('[data-test="first-run-choose"]')!.click()
    expect(selectProject).toHaveBeenCalled()
  })

  it('dropping a folder adds and opens it through addFolder', async () => {
    api.getPathForFile.mockReturnValue('/sites/new')
    setup([deployer])
    await flushPromises()
    const drop = new Event('drop', { bubbles: true, cancelable: true }) as Event & {
      dataTransfer: unknown
    }
    drop.dataTransfer = { files: [new File([''], 'new')] }
    q('[data-test="welcome"]')!.dispatchEvent(drop)
    await flushPromises()
    expect(addFolder).toHaveBeenCalledWith('/sites/new')
  })

  it('loads the projects from disk when it shows (it replaced the sidebar list that did)', async () => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    const getRecentProjects = vi.fn(async () => [deployer])
    window.electronAPI = new Proxy(
      { ...api, getRecentProjects },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    mount(Welcome, { attachTo: '#app' })
    await flushPromises()
    expect(getRecentProjects).toHaveBeenCalled()
    expect(q('[data-test="preview-name"]')?.textContent).toBe('deployer')
  })

  it('shows no first-run page while the list is still loading', async () => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    let resolve: (v: Project[]) => void = () => {}
    const getRecentProjects = vi.fn(() => new Promise<Project[]>((r) => (resolve = r)))
    window.electronAPI = new Proxy(
      { ...api, getRecentProjects },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    mount(Welcome, { attachTo: '#app' })
    await flushPromises()
    expect(document.body.textContent).not.toContain('Open a Laravel project')
    resolve([deployer])
    await flushPromises()
    expect(q('[data-test="preview-name"]')?.textContent).toBe('deployer')
    expect(document.activeElement).toBe(q('[role="listbox"]'))
  })

  it('a failed remove says so and keeps the project', async () => {
    setup([deployer, P('shop', 30)])
    await flushPromises()
    api.removeProject.mockRejectedValueOnce(new Error('disk full'))
    q('[data-test="welcome-remove"]')!.click()
    await flushPromises()
    useConfirm().answer(true)
    await flushPromises()
    const { useNoticeStore } = await import('../../stores/noticeStore')
    expect(useNoticeStore().notices.at(-1)?.message).toContain('disk full')
    expect(useProjectStore().projects.map((p) => p.id)).toContain('deployer')
  })

  describe('icons', () => {
    it('a project with a favicon shows it; one without shows its initial', async () => {
      api.projectIcon.mockImplementation(async (id: string) =>
        id === 'deployer' ? 'data:image/png;base64,AAAA' : null
      )
      setup([deployer, P('shop', 30)])
      await flushPromises()
      const [first, second] = options()
      expect(first.querySelector('img[data-test="avatar-img"]')?.getAttribute('src')).toBe(
        'data:image/png;base64,AAAA'
      )
      expect(second.querySelector('[data-test="avatar-initial"]')?.textContent?.trim()).toBe('S')
      expect(q('[data-test="preview-avatar"] img[data-test="avatar-img"]')).not.toBeNull()
      expect(api.projectIcon).toHaveBeenCalledTimes(2)
    })

    it('a favicon that fails to load falls back to the initial', async () => {
      api.projectIcon.mockResolvedValue('data:image/png;base64,broken')
      setup([deployer])
      await flushPromises()
      options()[0].querySelector('img[data-test="avatar-img"]')!.dispatchEvent(new Event('error'))
      await flushPromises()
      expect(options()[0].querySelector('[data-test="avatar-initial"]')?.textContent?.trim()).toBe(
        'D'
      )
    })

    it('rows and the Runs on tile show the mode icon', async () => {
      setup([deployer, P('shop', 30, { docker: { executionMode: 'docker' } }), P('intra', 40)])
      await flushPromises()
      const modes = options().map((o) =>
        o.querySelector('[data-test="mode-icon"]')?.getAttribute('data-mode')
      )
      expect(modes).toEqual(['sail', 'docker', 'local'])
      expect(
        q('[data-test="tile-runs-on"] [data-test="mode-icon"]')?.getAttribute('data-mode')
      ).toBe('sail')
    })

    it('every tile has an icon, and last runs show ✓ or ✕', async () => {
      api.getRunHistory.mockResolvedValue([run('ok()'), run('fail()', true)])
      setup([deployer])
      await flushPromises()
      for (const t of ['tile-runs-on', 'tile-branch', 'tile-versions', 'tile-remotes']) {
        expect(q(`[data-test="${t}"] svg, [data-test="${t}"] img`)).not.toBeNull()
      }
      const rows = [...document.querySelectorAll<HTMLElement>('[data-test="last-run"]')]
      expect(rows[0].querySelector('[data-test="run-ok"]')).not.toBeNull()
      expect(rows[1].querySelector('[data-test="run-error"]')).not.toBeNull()
    })
  })
})

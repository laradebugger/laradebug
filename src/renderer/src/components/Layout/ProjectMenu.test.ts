import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ProjectMenu from './ProjectMenu.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useBreakGlassStore } from '../../stores/breakGlassStore'

const showInFinder = vi.fn()
const updateProjectProduction = vi.fn(async () => {})
const breakGlassEnd = vi.fn(async () => {})
const gitBranch = vi.fn(async () => 'main')
let openProject: ReturnType<typeof vi.fn>

const staging = {
  id: 'r1',
  label: 'deployer.rtw.dev',
  host: 'staging.example.com',
  user: 'deploy',
  environment: 'staging'
}

function setup(
  opts: {
    sshConfigs?: unknown[]
    active?: string | null
    docker?: unknown
    missing?: string[]
  } = {}
) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  window.electronAPI = new Proxy(
    {
      showInFinder,
      updateProjectProduction,
      breakGlassEnd,
      breakGlassLog: vi.fn(async () => []),
      gitBranch,
      projectExists: vi.fn(async (id: string) => !(opts.missing ?? []).includes(id)),
      getRunHistory: vi.fn(async () => []),
      projectIcon: vi.fn(async () => null)
    },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
  ) as never
  const projects = useProjectStore()
  projects.projects = [
    {
      id: 'p1',
      name: 'deployer',
      path: '/a',
      lastOpened: '2026-10-05T10:00:00Z',
      sshConfigs: opts.sshConfigs ?? [],
      docker: opts.docker
    },
    { id: 'p2', name: 'shop-api', path: '/sites/shop-api', lastOpened: '2026-10-05T11:00:00Z' },
    { id: 'p3', name: 'intranet', path: '/code/intranet', lastOpened: '2026-10-01T09:00:00Z' }
  ] as never
  projects.activeProjectId = opts.active === undefined ? 'p1' : opts.active
  openProject = vi.fn(async () => true)
  projects.openProject = openProject as never
  if (projects.activeProjectId) useSessionStore().setActiveProject(projects.activeProjectId)
  const anchor = document.createElement('button')
  document.body.appendChild(anchor)
  return mount(ProjectMenu, { props: { open: true, anchorEl: anchor }, attachTo: '#app' })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
const names = () =>
  [...document.querySelectorAll('[data-test="switcher-row"]')].map((r) =>
    r.querySelector('[data-test="switcher-name"]')?.textContent?.trim()
  )
const targets = () => [...document.querySelectorAll<HTMLElement>('[data-test="target"]')]
async function filter(text: string) {
  const f = q('[data-test="switcher-filter"]') as HTMLInputElement
  f.value = text
  f.dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('ProjectMenu: the projects column', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists the projects, newest first, with ⌘1–9, and focuses the filter', async () => {
    setup()
    await flushPromises()
    expect(names()).toEqual(['shop-api', 'deployer', 'intranet'])
    expect(q('[data-test="switcher-row"]')?.textContent).toContain('⌘1')
    expect(document.activeElement).toBe(q('[data-test="switcher-filter"]'))
  })

  it('the filter narrows by name and by path', async () => {
    setup()
    await filter('shop')
    expect(names()).toEqual(['shop-api'])
    await filter('/code')
    expect(names()).toEqual(['intranet'])
  })

  it('a row opens its project and closes the menu', async () => {
    const w = setup()
    ;(document.querySelectorAll('[data-test="switcher-row"]')[0] as HTMLElement).click()
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('p2')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('⌘1–9 work only while the menu is open', async () => {
    const w = setup()
    await flushPromises()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', metaKey: true }))
    expect(openProject).toHaveBeenCalledWith('p3')
    openProject.mockClear()
    await w.setProps({ open: false })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }))
    expect(openProject).not.toHaveBeenCalled()
  })

  it('Open folder asks for a folder', async () => {
    setup()
    const selectProject = vi.fn(async () => {})
    useProjectStore().selectProject = selectProject as never
    q('[data-test="switcher-open-folder"]')!.click()
    await flushPromises()
    expect(selectProject).toHaveBeenCalled()
  })

  it('without a project only the projects column shows', () => {
    setup({ active: null })
    expect(q('[data-test="this-project"]')).toBeNull()
    expect(names()).toHaveLength(3)
  })
})

describe('ProjectMenu: this project', () => {
  beforeEach(() => vi.clearAllMocks())

  it('Run on shows the mode for this machine and user@host for remotes, the current one checked', () => {
    setup({ sshConfigs: [staging], docker: { executionMode: 'sail' } })
    expect(targets()).toHaveLength(2)
    expect(targets()[0].textContent).toContain('Sail')
    expect(targets()[0].getAttribute('aria-checked')).toBe('true')
    expect(targets()[1].textContent).toContain('deploy@staging.example.com')
    expect(targets()[1].textContent?.toLowerCase()).toContain('stag')
  })

  it('asks before the first switch to a remote, then switches', async () => {
    const w = setup({ sshConfigs: [staging] })
    targets()[1].click()
    await flushPromises()
    expect(useSessionStore().activeSession?.executionTarget).toBe('local')
    q('[data-test="confirm-remote"]')!.click()
    await flushPromises()
    expect(useSessionStore().activeSession?.executionTarget).toBe('r1')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('the production switches save through setProduction and keep the menu open', async () => {
    const w = setup()
    const treat = q('[aria-label="Treat as production"]')!
    expect(treat.getAttribute('aria-pressed')).toBe('false')
    treat.click()
    await flushPromises()
    expect(updateProjectProduction).toHaveBeenLastCalledWith('p1', {
      treatAs: true,
      allowWrites: false
    })
    expect(q('[aria-label="Treat as production"]')!.getAttribute('aria-pressed')).toBe('true')
    q('[aria-label="Allow assistant writes"]')!.click()
    await flushPromises()
    expect(updateProjectProduction).toHaveBeenLastCalledWith('p1', {
      treatAs: true,
      allowWrites: true
    })
    expect(w.emitted('close')).toBeFalsy()
  })

  it('break glass: opens the confirmation; when on, shows the time left and End; the log opens', async () => {
    const w = setup()
    q('[data-test="break-glass"]')!.click()
    await flushPromises()
    expect(q('[data-test="bg-name"]')).not.toBeNull()
    expect(w.emitted('close')).toBeTruthy()
    const glass = useBreakGlassStore()
    glass.now = Date.now()
    glass.until = { '/a': glass.now + 23 * 60_000 }
    await flushPromises()
    expect(q('[data-test="break-glass-on"]')?.textContent).toContain('23 min')
    q('[data-test="break-glass-end"]')!.click()
    await flushPromises()
    expect(breakGlassEnd).toHaveBeenCalledWith('/a')
    q('[data-test="break-glass-log"]')!.click()
    await flushPromises()
    expect(q('[data-test="bg-log-modal"]')).not.toBeNull()
  })

  it('Manage remotes and Project settings open their Preferences pages', async () => {
    const w = setup()
    const settings = useSettingsStore()
    q('[data-test="manage-remotes"]')!.click()
    expect(settings.showModal).toBe(true)
    expect(settings.page).toBe('remotes')
    settings.closeModal()
    q('[data-test="project-settings"]')!.click()
    expect(settings.showModal).toBe(true)
    expect(settings.page).toBe('environment')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('opens the Finder', () => {
    setup()
    q('[data-test="open-finder"]')!.click()
    expect(showInFinder).toHaveBeenCalledWith('/a')
  })
})

describe('ProjectMenu: missing folders and a steady size', () => {
  afterEach(() => document.body.replaceChildren())

  it('marks a project whose folder is gone and does not open it by click, Enter or ⌘N', async () => {
    setup({ missing: ['p2'] })
    await flushPromises()
    const rows = [...document.querySelectorAll<HTMLElement>('[data-test="switcher-row"]')]
    const shop = rows.find((r) => r.textContent?.includes('shop-api'))!
    expect(shop.getAttribute('aria-disabled')).toBe('true')
    expect(shop.textContent).toContain('not found')
    shop.dispatchEvent(new MouseEvent('mouseenter'))
    await new Promise((r) => setTimeout(r, 200))
    await flushPromises()
    expect(document.querySelector('#overlays')?.textContent).toContain(
      "Can't open: the folder is gone"
    )
    shop.click()
    shop.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1', metaKey: true }))
    await flushPromises()
    expect(openProject).not.toHaveBeenCalled()
    rows.find((r) => r.textContent?.includes('intranet'))!.click()
    await flushPromises()
    expect(openProject).toHaveBeenCalledWith('p3')
  })

  it('keeps one height whether it shows this project or a hovered one', async () => {
    setup()
    await flushPromises()
    const box = () => q('[data-test="menu-body"]')!
    expect(box().className).toMatch(/(^|\s)h-\[/)
    expect(box().className).not.toMatch(/max-h-/)
  })
})

describe('ProjectMenu: ⌘1–9 with something on top', () => {
  beforeEach(() => vi.clearAllMocks())

  it('do nothing while a confirm is showing or an open is in flight', async () => {
    setup()
    await flushPromises()
    const { useConfirm } = await import('../../composables/useConfirm')
    const confirm = useConfirm()
    void confirm.ask({ title: 'Unsaved', message: 'x' })
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }))
    expect(openProject).not.toHaveBeenCalled()
    confirm.answer(false)
    await flushPromises()
    let finish: (v: boolean) => void = () => {}
    openProject.mockImplementation(() => new Promise<boolean>((r) => (finish = r)))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '3', metaKey: true }))
    expect(openProject).toHaveBeenCalledTimes(1)
    finish(true)
    await flushPromises()
  })

  it('do nothing while the switch-to-remote confirm is up', async () => {
    setup({ sshConfigs: [{ ...staging, id: 'r-fresh' }] })
    targets()[1].click()
    await flushPromises()
    expect(q('[data-test="confirm-remote"]')).not.toBeNull()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '2', metaKey: true }))
    expect(openProject).not.toHaveBeenCalled()
  })
})

describe('ProjectMenu: hovering a project previews it', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-test="switcher-row"]')]
  const enter = (el: HTMLElement) => el.dispatchEvent(new MouseEvent('mouseenter'))
  async function settle() {
    vi.advanceTimersByTime(150)
    await flushPromises()
  }

  it('shows the hovered project read-only, and the controls come back on leave', async () => {
    setup()
    await flushPromises()
    enter(rows()[0]) // shop-api
    await settle()
    expect(q('[data-test="project-preview"] [data-test="preview-name"]')?.textContent?.trim()).toBe(
      'shop-api'
    )
    expect(q('[aria-label="Treat as production"]')).toBeNull()
    expect(q('[data-test="project-preview"]')?.textContent).toContain('⌘1')
    q('[data-test="switcher-list"]')!.dispatchEvent(new MouseEvent('mouseleave'))
    await settle()
    expect(q('[data-test="project-preview"]')).toBeNull()
    expect(q('[aria-label="Treat as production"]')).not.toBeNull()
  })

  it('hovering the open project keeps its controls', async () => {
    setup()
    await flushPromises()
    enter(rows()[1]) // deployer, the open one
    await settle()
    expect(q('[data-test="project-preview"]')).toBeNull()
    expect(q('[aria-label="Treat as production"]')).not.toBeNull()
  })

  it('moving with the keyboard previews too', async () => {
    setup()
    await flushPromises()
    rows()[2].dispatchEvent(new FocusEvent('focus'))
    await settle()
    expect(q('[data-test="preview-name"]')?.textContent?.trim()).toBe('intranet')
  })

  it('sweeping across rows looks up only where the pointer stops', async () => {
    setup()
    await flushPromises()
    enter(rows()[0])
    vi.advanceTimersByTime(40)
    enter(rows()[2])
    vi.advanceTimersByTime(40)
    enter(rows()[0])
    await settle()
    expect(gitBranch).toHaveBeenCalledTimes(1)
    expect(gitBranch).toHaveBeenCalledWith('/sites/shop-api')
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import ProjectMenu from './ProjectMenu.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSessionStore } from '../../stores/sessionStore'
import { usePalette } from '../../composables/usePalette'

const showInFinder = vi.fn()
function setup(sshConfigs: unknown[] = []) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  usePalette().close()
  window.electronAPI = new Proxy(
    { showInFinder },
    { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
  ) as never
  const projects = useProjectStore()
  projects.projects = [{ id: 'p1', name: 'Laravel', path: '/a', sshConfigs }] as never
  projects.activeProjectId = 'p1'
  useSessionStore().setActiveProject('p1')
  const anchor = document.createElement('button')
  document.body.appendChild(anchor)
  return mount(ProjectMenu, { props: { open: true, anchorEl: anchor } })
}
const staging = {
  id: 'r1',
  label: 'deployer.rtw.dev',
  host: 'h',
  user: 'u',
  environment: 'staging'
}
const row = (i: number) => document.querySelectorAll('[data-test="target"]')[i] as HTMLElement
const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click()

describe('ProjectMenu', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lists Local and the remotes with the current one checked', () => {
    setup([staging])
    const rows = document.querySelectorAll('[data-test="target"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].getAttribute('aria-checked')).toBe('true')
    expect(rows[1].textContent).toContain('deployer.rtw.dev')
    expect(rows[1].textContent?.toLowerCase()).toContain('stag')
  })

  it('asks before the first switch to a remote, then switches', async () => {
    const w = setup([staging])
    row(1).click()
    await w.vm.$nextTick()
    expect(useSessionStore().activeSession?.executionTarget).toBe('local')
    click('[data-test="confirm-remote"]')
    await w.vm.$nextTick()
    expect(useSessionStore().activeSession?.executionTarget).toBe('r1')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('opens the projects palette and the Finder', async () => {
    const w = setup()
    click('[data-test="switch-project"]')
    expect(usePalette().state.value.group).toBe('projects')
    click('[data-test="open-finder"]')
    expect(showInFinder).toHaveBeenCalledWith('/a')
    expect(w.emitted('close')).toBeTruthy()
  })

  it('moves between rows with the arrow keys', async () => {
    setup([staging])
    const rows = [...document.querySelectorAll<HTMLElement>('[role="menu"] button')]
    rows[0].focus()
    rows[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    expect(document.activeElement).toBe(rows[1])
    rows[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    expect(document.activeElement).toBe(rows[0])
  })
})

describe('ProjectMenu production switches', () => {
  it('toggles Treat as production and assistant writes, saved on the project, menu left open', async () => {
    const updateProjectProduction = vi.fn(async () => {})
    const w = setup()
    window.electronAPI = new Proxy(
      { showInFinder, updateProjectProduction },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    const treat = document.querySelector('[data-test="treat-as-production"]') as HTMLElement
    const writes = document.querySelector('[data-test="allow-production-writes"]') as HTMLElement
    expect(treat.getAttribute('aria-checked')).toBe('false')
    expect(writes.getAttribute('aria-checked')).toBe('false')
    treat.click()
    await w.vm.$nextTick()
    expect(updateProjectProduction).toHaveBeenLastCalledWith('p1', {
      treatAs: true,
      allowWrites: false
    })
    expect(useProjectStore().activeProject?.production).toEqual({
      treatAs: true,
      allowWrites: false
    })
    expect(treat.getAttribute('aria-checked')).toBe('true')
    writes.click()
    await w.vm.$nextTick()
    expect(updateProjectProduction).toHaveBeenLastCalledWith('p1', {
      treatAs: true,
      allowWrites: true
    })
    expect(w.emitted('close')).toBeFalsy()
  })
})

describe('ProjectMenu break glass', () => {
  it('opens the confirmation, ends break glass when it is on, and opens the log', async () => {
    const breakGlassEnd = vi.fn(async () => {})
    const w = setup()
    window.electronAPI = new Proxy(
      { showInFinder, breakGlassEnd, breakGlassLog: vi.fn(async () => []) },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
    const row = () => document.querySelector('[data-test="break-glass"]') as HTMLElement
    expect(row().textContent).toContain('Break glass…')
    row().click()
    await w.vm.$nextTick()
    expect(document.querySelector('[data-test="bg-name"]')).not.toBeNull()
    expect(w.emitted('close')).toBeTruthy()
    const { useBreakGlassStore } = await import('../../stores/breakGlassStore')
    useBreakGlassStore().until = { '/a': Date.now() + 60_000 }
    await w.vm.$nextTick()
    expect(row().textContent).toContain('End break glass')
    row().click()
    await w.vm.$nextTick()
    expect(breakGlassEnd).toHaveBeenCalledWith('/a')
    ;(document.querySelector('[data-test="break-glass-log"]') as HTMLElement).click()
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(document.querySelector('[data-test="bg-log-modal"]')).not.toBeNull()
  })
})

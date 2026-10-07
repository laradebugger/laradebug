import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import SaveSnippetPopover from './SaveSnippetPopover.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useNoticeStore } from '../../stores/noticeStore'

const api = {
  snippetsList: vi.fn(),
  snippetsWrite: vi.fn()
}

function setup(withProject = true) {
  document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
  setActivePinia(createPinia())
  vi.clearAllMocks()
  window.electronAPI = api as never
  api.snippetsList.mockImplementation(async (scope: string) => ({
    folders:
      scope === 'project'
        ? [{ scope: 'project', slug: 'deployments', name: 'Deployments' }]
        : [{ scope: 'global', slug: 'users', name: 'Users' }],
    snippets: []
  }))
  api.snippetsWrite.mockResolvedValue(undefined)
  if (withProject) {
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'deployer', path: '/d', lastOpened: '' }]
    projects.activeProjectId = 'p1'
  }
  const anchor = document.createElement('button')
  document.body.appendChild(anchor)
  return mount(SaveSnippetPopover, {
    props: { open: true, code: "D::where('s', 'failed');", anchorEl: anchor },
    attachTo: '#app'
  })
}
const q = (sel: string) => document.querySelector(sel) as HTMLElement | null
async function type(text: string) {
  const name = q('[data-test="snippet-name"]') as HTMLInputElement
  name.value = text
  name.dispatchEvent(new Event('input'))
  await flushPromises()
}
const enter = () =>
  q('[data-test="snippet-name"]')!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
  )

describe('SaveSnippetPopover', () => {
  beforeEach(() => vi.useRealTimers())

  it('focuses the name, defaults to This project, and lists that scope’s folders', async () => {
    setup()
    await flushPromises()
    expect(document.activeElement).toBe(q('[data-test="snippet-name"]'))
    expect(q('[data-test="where-project"]')?.getAttribute('aria-pressed')).toBe('true')
    const options = [
      ...document.querySelectorAll<HTMLOptionElement>('[data-test="snippet-folder"] option')
    ]
    expect(options.map((o) => o.textContent?.trim())).toEqual([
      'No folder',
      'Deployments',
      'New folder…'
    ])
    q('[data-test="where-global"]')!.click()
    await flushPromises()
    const again = [
      ...document.querySelectorAll<HTMLOptionElement>('[data-test="snippet-folder"] option')
    ]
    expect(again.map((o) => o.textContent?.trim())).toContain('Users')
  })

  it('shows the file path and saves on Enter, then offers Open', async () => {
    const w = setup()
    await flushPromises()
    const select = q('[data-test="snippet-folder"]') as HTMLSelectElement
    select.value = 'deployments'
    select.dispatchEvent(new Event('change'))
    await type('Failed deployments')
    expect(q('[data-test="snippet-path"]')?.textContent?.trim()).toBe(
      'deployments/failed-deployments.php'
    )
    enter()
    await flushPromises()
    expect(api.snippetsWrite).toHaveBeenCalledWith(
      { scope: 'project', projectId: 'p1', folder: 'deployments', slug: 'failed-deployments' },
      "D::where('s', 'failed');",
      true
    )
    expect(w.emitted('close')).toBeTruthy()
    const notice = useNoticeStore().notices.at(-1)!
    expect(notice.message).toBe('Saved to Deployments')
    const open = vi.spyOn(useFileStore(), 'openSnippet').mockResolvedValue()
    await notice.action!.run()
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ slug: 'failed-deployments' }))
  })

  it('a new folder is named in place', async () => {
    setup()
    await flushPromises()
    const select = q('[data-test="snippet-folder"]') as HTMLSelectElement
    select.value = '__new__'
    select.dispatchEvent(new Event('change'))
    await flushPromises()
    const folder = q('[data-test="snippet-new-folder"]') as HTMLInputElement
    folder.value = 'Queue jobs'
    folder.dispatchEvent(new Event('input'))
    await type('Retry')
    expect(q('[data-test="snippet-path"]')?.textContent?.trim()).toBe('queue-jobs/retry.php')
  })

  it('a clash says so and stays open', async () => {
    const w = setup()
    api.snippetsWrite.mockRejectedValue(new Error('… Error: exists: /x'))
    await flushPromises()
    await type('Retry')
    enter()
    await flushPromises()
    expect(q('[data-test="snippet-error"]')?.textContent).toContain(
      'A snippet with that name exists'
    )
    expect(w.emitted('close')).toBeFalsy()
  })

  it('without a project, only Everywhere', async () => {
    setup(false)
    await flushPromises()
    expect(q('[data-test="where-project"]')).toBeNull()
    await type('Retry')
    enter()
    await flushPromises()
    expect(api.snippetsWrite).toHaveBeenCalledWith(
      { scope: 'global', folder: null, slug: 'retry' },
      expect.any(String),
      true
    )
  })

  it('an empty name does not save', async () => {
    setup()
    await flushPromises()
    await type('***')
    enter()
    await flushPromises()
    expect(api.snippetsWrite).not.toHaveBeenCalled()
  })

  it('a new folder name without a letter or digit does not save to the root, it says why', async () => {
    setup()
    await flushPromises()
    const select = q('[data-test="snippet-folder"]') as HTMLSelectElement
    select.value = '__new__'
    select.dispatchEvent(new Event('change'))
    await flushPromises()
    const folder = q('[data-test="snippet-new-folder"]') as HTMLInputElement
    folder.value = '!!!'
    folder.dispatchEvent(new Event('input'))
    await type('Retry')
    enter()
    await flushPromises()
    expect(api.snippetsWrite).not.toHaveBeenCalled()
    expect(q('[data-test="snippet-error"]')?.textContent).toContain(
      'folder name needs a letter or a digit'
    )
  })
})

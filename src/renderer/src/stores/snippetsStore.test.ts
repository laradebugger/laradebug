import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useSnippetsStore } from './snippetsStore'
import { useProjectStore } from './projectStore'
import { useNoticeStore } from './noticeStore'

const listing = (slug: string) => ({
  folders: [],
  snippets: [{ scope: 'global', folder: null, slug, name: slug, firstLine: 'x', fields: 0 }]
})
const api = {
  snippetsList: vi.fn(),
  snippetsWrite: vi.fn()
}

describe('snippetsStore', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    window.electronAPI = api as never
    api.snippetsList.mockImplementation(async (scope: string) =>
      listing(scope === 'project' ? 'p' : 'g')
    )
  })

  it('refreshes both scopes, and only everywhere without a project', async () => {
    const s = useSnippetsStore()
    await s.refresh()
    expect(api.snippetsList).toHaveBeenCalledTimes(1)
    expect(api.snippetsList).toHaveBeenCalledWith('global', undefined)
    expect(s.project.snippets).toEqual([])
    expect(s.global.snippets[0].slug).toBe('g')
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'A', path: '/a', lastOpened: '' }]
    projects.activeProjectId = 'p1'
    await s.refresh()
    expect(api.snippetsList).toHaveBeenCalledWith('project', 'p1')
    expect(s.project.snippets[0].slug).toBe('p')
  })

  it('a failed save says why and returns false', async () => {
    api.snippetsWrite.mockRejectedValue(
      new Error("Error invoking remote method 'snippets:write': Error: exists: /x/y.php")
    )
    const s = useSnippetsStore()
    const ok = await s.save({ scope: 'global', folder: null, slug: 'y' }, 'code', true)
    expect(ok).toBe(false)
    expect(useNoticeStore().notices.at(-1)?.message).toBe('A snippet with that name exists')
  })

  it('maps the main errors to sentences', () => {
    const s = useSnippetsStore()
    expect(s.errorText(new Error('… Error: exists: /a'))).toBe('A snippet with that name exists')
    expect(s.errorText(new Error('… Error: unwritable: /p/.laradebug/snippets'))).toBe(
      "Can't write to /p/.laradebug/snippets"
    )
    expect(s.errorText(new Error('boom'))).toBe('boom')
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import FileBrowser from './FileBrowser.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'

// Every onX listener returns an unsubscribe; every other call resolves to an empty array
const api = new Proxy({} as Record<string, unknown>, {
  get: (_target, name: string) =>
    name.startsWith('on') ? () => () => {} : () => Promise.resolve([])
})

describe('FileBrowser', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as never
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'app', path: '/sites/app', lastOpened: 0 } as never]
    projects.activeProjectId = 'p1'
  })

  it('the execution environment button opens Preferences on Environment', async () => {
    const w = mount(FileBrowser, { global: { stubs: { FileTree: true, ContextMenu: true } } })
    await flushPromises()
    await w.get('[data-test="open-environment"]').trigger('click')
    const settings = useSettingsStore()
    expect(settings.showModal).toBe(true)
    expect(settings.page).toBe('environment')
  })
})

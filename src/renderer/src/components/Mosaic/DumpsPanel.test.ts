import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import DumpsPanel from './DumpsPanel.vue'
import { useDebuggerStore } from '../../stores/debuggerStore'
import { useProjectStore } from '../../stores/projectStore'

describe('DumpsPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { saveLayout: async () => {}, getLayout: async () => null } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('names the bound ports when listening and empty, and is off otherwise', async () => {
    const store = useDebuggerStore()
    const off = mount(DumpsPanel)
    expect(off.text()).toContain('not captured this run')
    await off.get('[data-test="capture-switch"]').trigger('change')
    expect(off.emitted('toggleCapture')).toHaveLength(1)
    store.setListening(true)
    store.setPorts([23517, 9191])
    expect(mount(DumpsPanel).text()).toContain('listening on 23517 · 9191')
  })
})

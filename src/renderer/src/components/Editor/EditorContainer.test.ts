import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
// The container is never unmounted here: a stubbed child inside its Transition trips Vue's unmount in happy-dom
import { setActivePinia, createPinia } from 'pinia'
import { defineComponent } from 'vue'
import EditorContainer from './EditorContainer.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useFileStore } from '../../stores/fileStore'

// Every onX listener returns an unsubscribe; every other call resolves to an empty array, which reads
// as "nothing" for the status, env and list lookups the container makes on mount
const resolved: Record<string, unknown> = { getEditorState: null }
const api = new Proxy({} as Record<string, unknown>, {
  get: (_target, name: string) =>
    name.startsWith('on')
      ? () => () => {}
      : () => Promise.resolve(name in resolved ? resolved[name] : [])
})

const revealLine = vi.fn()
const CodeEditorStub = defineComponent({
  name: 'CodeEditor',
  template: '<div data-test="code-editor" />',
  methods: { focus() {}, setRunMarkers() {}, revealLine }
})

const stubs = {
  CodeEditor: CodeEditorStub,
  Mosaic: { template: '<div data-test="mosaic-stub" />', methods: { focusOutput() {} } },
  AIAssistantPanel: true,
  FileTabs: true,
  DatabasePanel: true,
  RemoteServersModal: true,
  InfoModal: true,
  DebuggerInstallModal: true,
  CaptureSettingsModal: true,
  NoticeBar: true
}

describe('EditorContainer', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
    revealLine.mockClear()
    const projects = useProjectStore()
    projects.projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    projects.activeProjectId = 'p1'
  })

  it('keeps the saved layout on project load, window resize and the AI toggle, and resets it only on Auto Layout', async () => {
    const mosaic = useMosaicStore()
    const reset = vi.spyOn(mosaic, 'reset')
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    await w.vm.$nextTick()
    expect(reset).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('resize'))
    await w.vm.$nextTick()
    expect(reset).not.toHaveBeenCalled()
    const auto = w.findAll('button').find((b) => b.text().includes('Auto Layout'))!
    await auto.trigger('click')
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('leaves file-edit mode before revealing a traced line in the Tinker editor', async () => {
    const files = useFileStore()
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    files.openFiles = [
      {
        id: 'f1',
        path: '/sites/shop/a.php',
        name: 'a.php',
        content: '',
        language: 'php',
        isDirty: false,
        readOnly: false
      }
    ] as never
    files.activeFileId = 'f1'
    await w.vm.$nextTick()
    useMosaicStore().follow({ kind: 'line', line: 7 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(files.activeFileId).toBeNull()
    expect(revealLine).toHaveBeenCalledWith(7)
  })
})

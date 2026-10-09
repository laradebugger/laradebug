import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
// The container is never unmounted here: a stubbed child inside its Transition trips Vue's unmount in happy-dom
import { setActivePinia, createPinia } from 'pinia'
import { defineComponent } from 'vue'
import EditorContainer from './EditorContainer.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useMosaicStore } from '../../stores/mosaicStore'
import { useFileStore } from '../../stores/fileStore'
import { useSessionStore, errorResult } from '../../stores/sessionStore'
import { useAIStore } from '../../stores/aiStore'
import { useUIStore } from '../../stores/uiStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useDatabaseStore } from '../../stores/databaseStore'

// Every onX listener returns an unsubscribe; every other call resolves to an empty array, which reads
// as "nothing" for the status, env and list lookups the container makes on mount
const resolved: Record<string, unknown> = { getEditorState: null }
// Every call the container made, by method name
const calls: Record<string, unknown[][]> = {}
// The menu callbacks the container registers, so a test can fire them
const menu: Record<string, (...args: unknown[]) => void> = {}
const api = new Proxy({} as Record<string, unknown>, {
  get: (_target, name: string) =>
    name.startsWith('on')
      ? (cb: (...args: unknown[]) => void) => {
          menu[name] = cb
          return () => {}
        }
      : (...args: unknown[]) => {
          ;(calls[name] ??= []).push(args)
          return Promise.resolve(name in resolved ? resolved[name] : [])
        }
})

const revealLine = vi.fn()
const setRunMarkers = vi.fn()
const insertText = vi.fn(() => true)
const replaceText = vi.fn(() => true)
const insertSnippet = vi.fn(() => true)
const selectedText = vi.fn(() => '')
const CodeEditorStub = defineComponent({
  name: 'CodeEditor',
  template: '<div data-test="code-editor" />',
  methods: {
    focus() {},
    setRunMarkers,
    revealLine,
    insertText,
    replaceText,
    insertSnippet,
    selectedText
  }
})

const stubs = {
  CodeEditor: CodeEditorStub,
  Mosaic: { template: '<div data-test="mosaic-stub" />', methods: { focusOutput() {} } },
  AssistantPanel: true,
  RunCodeModal: true,
  FileTabs: true,
  DatabasePanel: true,
  InfoModal: true,
  DebuggerInstallModal: true,
  CaptureSettingsModal: true,
  NoticeBar: true
}

describe('EditorContainer', () => {
  beforeEach(() => {
    // Dialogs teleport here (the Save as snippet popover follows its header button)
    if (!document.getElementById('overlays')) {
      const o = document.createElement('div')
      o.id = 'overlays'
      document.body.appendChild(o)
    }
    setActivePinia(createPinia())
    window.electronAPI = api as unknown as typeof window.electronAPI
    revealLine.mockClear()
    insertText.mockClear()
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
    expect(w.findAll('button').find((b) => b.text().includes('Auto Layout'))).toBeUndefined()
    ;(w.vm as unknown as { autoLayout: () => void }).autoLayout()
    expect(reset).toHaveBeenCalledTimes(1)
  })

  it('runs from the Code header and cancels while running; no toolbar, no History button', async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    useSessionStore().updateCode('p1', '1;')
    await w.vm.$nextTick()
    expect(w.find('[data-test="run"]').exists()).toBe(true)
    expect(w.text()).not.toContain('Clear')
    expect(w.find('[title="View run history"]').exists()).toBe(false)
    useSessionStore().setExecuting('p1', true)
    await w.vm.$nextTick()
    expect(w.find('[data-test="run"]').exists()).toBe(false)
    expect(w.get('[data-test="cancel"]').text()).toContain('Cancel')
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
  it("opens the assistant run's code at the traced line instead of the editor, which holds the user's code", async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const session = useSessionStore()
    session.setActiveProject('p1')
    session.setResult('p1', {
      ...errorResult(''),
      status: 'ok',
      source: { kind: 'assistant', code: 'User::count();', model: 'claude-sonnet-4-5' }
    })
    await w.vm.$nextTick()
    useMosaicStore().follow({ kind: 'line', line: 1 })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(revealLine).not.toHaveBeenCalled()
    expect(useAIStore().codeView).toEqual({
      code: 'User::count();',
      model: 'claude-sonnet-4-5',
      line: 1
    })
  })

  it('clearing every panel hides the capture column again', async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const mosaic = useMosaicStore()
    mosaic.reportState('logs', 'open')
    expect(mosaic.captured).toBe(true)
    ;(w.vm as unknown as { clearAllPanels: () => void }).clearAllPanels()
    expect(mosaic.captured).toBe(false)
    w.unmount()
  })

  it('hands an insert request from the assistant to the editor and clears it', async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    useUIStore().requestInsert('User::count();')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(insertText).toHaveBeenCalledWith('User::count();')
    expect(useUIStore().insertRequest).toBeNull()
    useUIStore().requestInsert('User::all();', 'all')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(replaceText).toHaveBeenCalledWith('User::all();')
  })
  it('⌘J from the menu opens the assistant with the composer focused, and closes it again', async () => {
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'm',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const ai = useAIStore()
    const before = ai.focusRequest
    menu.onMenuAssistant('toggle')
    await w.vm.$nextTick()
    expect(ai.showPanel).toBe(true)
    expect(ai.focusRequest).toBe(before + 1)
    menu.onMenuAssistant('toggle')
    expect(ai.showPanel).toBe(false)
  })
  it('lets only the Tinker editor publish its selection, never a file tab', async () => {
    const files = useFileStore()
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    expect(w.get('[data-test="code-editor"]').attributes('publish-selection')).toBe('true')
    files.openFiles = [
      {
        id: 'f1',
        path: '/sites/shop/.env',
        name: '.env',
        content: 'APP_KEY=x',
        language: 'plaintext',
        isDirty: false,
        readOnly: false
      }
    ] as never
    files.activeFileId = 'f1'
    await w.vm.$nextTick()
    expect(w.get('[data-test="code-editor"]').attributes('publish-selection')).toBeUndefined()
  })

  it('falls back to the session when the editor cannot take a replace yet', async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    replaceText.mockReturnValueOnce(false)
    useUIStore().requestInsert('User::all();', 'all')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(useSessionStore().getSession('p1')?.code).toBe('User::all();')
  })
  it('docked in the drawer: no column beside the code, and ⌘J opens the drawer with the composer focused', async () => {
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'm',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const db = useDatabaseStore()
    const ai = useAIStore()
    db.setAssistantDock('drawer')
    db.closePanel()
    const before = ai.focusRequest
    menu.onMenuAssistant('toggle')
    await w.vm.$nextTick()
    expect(db.isOpen).toBe(true)
    expect(ai.showPanel).toBe(true)
    expect(ai.focusRequest).toBe(before + 1)
    expect(w.find('assistant-panel-stub').exists()).toBe(false)
    // a collapsed drawer shows only its header: ⌘J opens it all the way
    ai.closePanel()
    db.setView('collapsed')
    menu.onMenuAssistant('toggle')
    await w.vm.$nextTick()
    expect(db.view).toBe('open')
  })
  it('docked and out of sight (drawer closed or collapsed): ⌘J and the AI button reveal it instead of closing it', async () => {
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'm',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const db = useDatabaseStore()
    const ai = useAIStore()
    db.setAssistantDock('drawer')
    ai.openPanel()
    db.closePanel()
    const before = ai.focusRequest
    menu.onMenuAssistant('toggle')
    await w.vm.$nextTick()
    expect(ai.showPanel).toBe(true)
    expect(db.isOpen).toBe(true)
    expect(ai.focusRequest).toBe(before + 1)
    // visible now: ⌘J closes it
    menu.onMenuAssistant('toggle')
    await w.vm.$nextTick()
    expect(ai.showPanel).toBe(false)
    // the AI button does the same
    ai.openPanel()
    db.setView('collapsed')
    await w.get('[data-test="ai-toggle"]').trigger('click')
    expect(ai.showPanel).toBe(true)
    expect(db.view).toBe('open')
    // a toggle: on is an attribute the role draws, so hovering an on toggle keeps it on
    expect(w.get('[data-test="ai-toggle"]').attributes('aria-pressed')).toBe('true')
  })
  it('docked and out of sight: a tool request arriving reveals the drawer', async () => {
    const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
    await flushPromises()
    const db = useDatabaseStore()
    const ai = useAIStore()
    db.setAssistantDock('drawer')
    ai.openPanel()
    db.closePanel()
    ai.toolRequests.push({
      id: 'w1',
      conversationId: 'c',
      kind: 'write',
      toolName: 'database_write',
      input: {},
      canAlwaysAllow: false,
      description: 'Update t',
      projectPath: '/p'
    })
    await w.vm.$nextTick()
    expect(db.isOpen).toBe(true)
  })
  describe('a snippet tab', () => {
    const ref = {
      scope: 'project' as const,
      projectId: 'p1',
      folder: 'deployments',
      slug: 'failed-deployments'
    }
    async function mountWithSnippet() {
      resolved.snippetsRead = "D::where('s', ${1:'failed'})->sub${2:Week}();"
      resolved.executeCode = {
        runId: 'r1',
        source: { kind: 'user' },
        status: 'ok',
        resultMode: 'all',
        blocks: [],
        exception: null,
        parseError: null,
        notices: [],
        sqlQueries: [],
        httpRequests: [],
        stderr: '',
        exitCode: 0,
        executionTime: 1,
        output: ''
      }
      const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
      await flushPromises()
      useSessionStore().setSessionId('p1', 's1')
      await useFileStore().openSnippet(ref)
      await flushPromises()
      return w
    }

    it('has its own header: where it lives, Save, Insert into Untitled 1 and Run', async () => {
      const w = await mountWithSnippet()
      expect(w.get('[data-test="snippet-where"]').text()).toBe(
        'Snippet · Deployments · this project'
      )
      expect(w.find('[data-test="save"]').exists()).toBe(true)
      expect(w.get('[data-test="snippet-insert"]').text()).toBe('Insert into Untitled 1')
      expect(w.find('[data-test="run"]').exists()).toBe(true)
    })

    it('Run runs the code with its defaults, as a snippet', async () => {
      const w = await mountWithSnippet()
      delete calls.executeCode
      await w.get('[data-test="run"]').trigger('click')
      await flushPromises()
      expect(calls.executeCode?.[0]?.[1]).toBe("D::where('s', 'failed')->subWeek();")
      expect(useSessionStore().getSession('p1')?.result?.source).toEqual({
        kind: 'snippet',
        name: 'Failed deployments',
        code: "D::where('s', 'failed')->subWeek();"
      })
    })

    it('a snippet run keeps its line links, underlines and hover off the Untitled code', async () => {
      const w = await mountWithSnippet()
      resolved.executeCode = {
        ...(resolved.executeCode as object),
        status: 'error',
        exception: { class: 'Error', message: 'boom', line: 1, file: '', trace: [] }
      }
      await w.get('[data-test="run"]').trigger('click')
      await flushPromises()
      useFileStore().clearActiveFile()
      await flushPromises()
      setRunMarkers.mockClear()
      useSessionStore().setResult('p1', { ...useSessionStore().getSession('p1')!.result! })
      await flushPromises()
      expect(setRunMarkers).toHaveBeenLastCalledWith([])
      const ai = useAIStore()
      const show = vi.spyOn(ai, 'showRunCode')
      useMosaicStore().follow({ kind: 'line', line: 1 })
      await flushPromises()
      expect(show).toHaveBeenCalledWith(
        "D::where('s', 'failed')->subWeek();",
        'Failed deployments',
        1
      )
      expect(w.findComponent({ name: 'CodeEditor' }).vm.$attrs['origin-lines']).toEqual([])
    })

    it('Insert into Untitled 1 goes back to the Tinker editor and inserts with fields', async () => {
      const w = await mountWithSnippet()
      insertSnippet.mockClear()
      await w.get('[data-test="snippet-insert"]').trigger('click')
      await flushPromises()
      expect(useFileStore().activeFileId).toBeNull()
      expect(insertSnippet).toHaveBeenCalledWith("D::where('s', ${1:'failed'})->sub${2:Week}();")
    })
  })
  describe('⌘S', () => {
    beforeEach(() => {
      if (!document.getElementById('overlays')) {
        const o = document.createElement('div')
        o.id = 'overlays'
        document.body.appendChild(o)
      }
    })
    const saveShortcut = (w: { vm: unknown }) =>
      (w.vm as { saveShortcut: () => Promise<void> }).saveShortcut()

    it('⌘S routes by the active editor', async () => {
      resolved.snippetsList = { folders: [], snippets: [] }
      resolved.readFile = { content: 'x', encoding: 'utf-8', size: 1, editable: true }
      resolved.writeFile = { success: true }
      const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
      await flushPromises()
      const files = useFileStore()
      const save = vi.spyOn(files, 'saveFile')
      // a file tab: the file is saved, no popover
      await files.openFile('/sites/shop/app/User.php')
      await saveShortcut(w)
      await flushPromises()
      expect(save).toHaveBeenCalledWith(files.activeFileId)
      expect(document.querySelector('[data-test="save-snippet"]')).toBeNull()
      // a snippet tab: the snippet is saved
      resolved.snippetsRead = 'y();'
      await files.openSnippet({ scope: 'global', folder: null, slug: 'y' })
      save.mockClear()
      await saveShortcut(w)
      expect(save).toHaveBeenCalledWith(files.activeFileId)
      // the Tinker editor is not a file: ⌘S does nothing there (Save as snippet is a click)
      files.clearActiveFile()
      useSessionStore().updateCode('p1', 'a();\nb();')
      await flushPromises()
      selectedText.mockReturnValue('b();')
      save.mockClear()
      await saveShortcut(w)
      await flushPromises()
      expect(save).not.toHaveBeenCalled()
      expect(document.querySelector('[data-test="save-snippet"]')).toBeNull()
    })

    it('Save as snippet is a header button whenever there is code: the selection, or all of it', async () => {
      resolved.snippetsList = { folders: [], snippets: [] }
      const w = mount(EditorContainer, { global: { stubs }, attachTo: document.body })
      await flushPromises()
      useSessionStore().updateCode('p1', '')
      await flushPromises()
      expect(w.find('[data-test="save-as-snippet"]').exists()).toBe(false)
      useSessionStore().updateCode('p1', 'whole();\npart();')
      selectedText.mockReturnValue('')
      await flushPromises()
      expect(w.find('[data-test="save-as-snippet"]').text()).not.toContain('⌘S')
      await w.get('[data-test="save-as-snippet"]').trigger('click')
      await flushPromises()
      let codes = [...document.querySelectorAll('[data-test="save-snippet-code"]')]
      expect(codes.at(-1)?.textContent).toBe('whole();\npart();')
      selectedText.mockReturnValue('part();')
      await w.get('[data-test="save-as-snippet"]').trigger('click')
      await flushPromises()
      codes = [...document.querySelectorAll('[data-test="save-snippet-code"]')]
      expect(codes.at(-1)?.textContent).toBe('part();')
    })
  })
})

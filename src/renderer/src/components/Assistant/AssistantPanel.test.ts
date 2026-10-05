import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ToolRequest } from '@shared/types'
import AssistantPanel from './AssistantPanel.vue'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useOverlays } from '../../composables/useOverlays'
import { useDatabaseStore } from '../../stores/databaseStore'

const api = {
  aiAnswerToolRequest: vi.fn(async () => {}),
  aiCancelStream: vi.fn(async () => {}),
  aiSendMessage: vi.fn(async () => {}),
  aiGetModels: vi.fn(async () => ({ available: true, models: [] })),
  readFile: vi.fn(async () => ({ content: '', editable: false })),
  permissionsGetStatus: vi.fn(async () => ({
    status: { documents: 'granted', downloads: 'granted', desktop: 'granted', pictures: 'granted' }
  })),
  platform: 'linux'
}

const permission: ToolRequest = {
  id: 'p1',
  conversationId: 'c',
  kind: 'permission',
  toolName: 'Bash',
  input: { command: 'ls' },
  canAlwaysAllow: false,
  description: 'Run a command',
  projectPath: '/sites/shop'
}

const key = (target: EventTarget, init: KeyboardEventInit) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))

describe('AssistantPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.aiAnswerToolRequest.mockClear()
    api.aiCancelStream.mockClear()
    window.electronAPI = new Proxy(api, {
      get: (t, k: string) =>
        k in t
          ? t[k as keyof typeof t]
          : k.startsWith('on')
            ? () => () => {}
            : vi.fn(async () => null)
    }) as never
    useProjectStore().projects = [{ id: 'p1', name: 'Shop', path: '/sites/shop' }] as never
    useProjectStore().activeProjectId = 'p1'
    useSettingsStore().settings.ai = {
      enabled: true,
      provider: 'anthropic',
      anthropicApiKey: 'k',
      model: 'sonnet',
      ollamaBaseUrl: '',
      basePrompt: '',
      autocomplete: {} as never,
      claudeCodePermissions: { modalShown: true } as never
    }
    useSessionStore().setActiveProject('p1')
    const store = useAIStore()
    store.newConversation()
    store.conversationId = 'c'
  })

  it('⌘↵ allows the first pending card and ⎋ denies it; with a modal open the keys leave it alone', async () => {
    const store = useAIStore()
    store.addUserMessage('do it')
    store.addToolRequest(permission)
    store.addToolRequest({ ...permission, id: 'p2' })
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await w.vm.$nextTick()
    key(document.body, { key: 'Enter', metaKey: true })
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('p1', { behavior: 'allow' })
    await w.vm.$nextTick()
    const unregister = useOverlays().register({
      id: 'dummy',
      kind: 'modal',
      closable: true,
      close: () => {},
      el: () => null
    })
    key(document.body, { key: 'Escape' })
    expect(api.aiAnswerToolRequest).toHaveBeenCalledTimes(1)
    unregister()
    key(document.body, { key: 'Escape' })
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('p2', { behavior: 'deny' })
    w.unmount()
  })

  it('leaves the card alone when the keys come from outside the column or from a held key', async () => {
    const store = useAIStore()
    store.addUserMessage('do it')
    store.addToolRequest(permission)
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await w.vm.$nextTick()
    // the editor (or any field) elsewhere in the app: ⌘↵ is Run there, not Allow
    const outside = document.createElement('textarea')
    document.getElementById('app')!.appendChild(outside)
    outside.focus()
    key(outside, { key: 'Enter', metaKey: true })
    key(outside, { key: 'Escape' })
    expect(api.aiAnswerToolRequest).not.toHaveBeenCalled()
    expect(store.toolRequests).toHaveLength(1)
    // a held key must not approve the next card the moment it appears
    outside.blur()
    key(document.body, { key: 'Enter', metaKey: true, repeat: true })
    expect(api.aiAnswerToolRequest).not.toHaveBeenCalled()
    // from the column itself it acts
    const input = w.get('[data-test="composer-input"]').element as HTMLTextAreaElement
    input.focus()
    key(input, { key: 'Enter', metaKey: true })
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('p1', { behavior: 'allow' })
    outside.remove()
    w.unmount()
  })

  it('commits a write card from ⌘↵ only with focus in the column, not from the page body', async () => {
    const store = useAIStore()
    store.addUserMessage('change it')
    store.addToolRequest({
      ...permission,
      id: 'w1',
      kind: 'write',
      toolName: 'database_write',
      write: {
        sql: 'delete from t where id = 1',
        table: 't',
        kind: 'delete',
        affected: 1,
        dryRunMs: 1,
        error: null,
        notDryRun: null,
        production: null,
        stageable: false,
        breakGlass: false
      }
    })
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await w.vm.$nextTick()
    key(document.body, { key: 'Enter', metaKey: true })
    expect(api.aiAnswerToolRequest).not.toHaveBeenCalled()
    const input = w.get('[data-test="composer-input"]').element as HTMLTextAreaElement
    input.focus()
    key(input, { key: 'Enter', metaKey: true })
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'commit' })
    w.unmount()
  })

  it('⎋ with no card still stops the stream, and an Ask focuses the composer', async () => {
    const store = useAIStore()
    store.addUserMessage('go')
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    const input = w.get('[data-test="composer-input"]').element as HTMLTextAreaElement
    key(input, { key: 'Escape' })
    expect(api.aiCancelStream).toHaveBeenCalledTimes(1)
    expect(api.aiAnswerToolRequest).not.toHaveBeenCalled()
    store.requestFocus()
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(document.activeElement).toBe(input)
    w.unmount()
  })

  it('names the provider and model in its header', () => {
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    const header = w.get('header').text()
    expect(header).toContain('Assistant')
    expect(header).toContain('Anthropic')
    expect(header).toContain('sonnet')
    // no environment badge before the project info is in
    expect(w.find('[data-test="env-badge"]').exists()).toBe(false)
    w.unmount()
  })

  it('shows the environment in its header once the project info is in', async () => {
    useSessionStore().setProjectInfo(
      'p1',
      {
        php: '8.3',
        laravel: '12',
        connection: 'mysql',
        database: 'shop',
        environment: 'production',
        host: 'db'
      },
      'ready'
    )
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    const badge = w.get('header [data-test="env-badge"]')
    expect(badge.text()).toBe('production')
    expect(badge.classes()).toContain('env-production')
    w.unmount()
  })
  it('focuses the composer when the column opens on a request made before it existed (⌘J, Ask)', async () => {
    const store = useAIStore()
    store.requestFocus()
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    const input = w.get('[data-test="composer-input"]').element
    expect(document.activeElement).toBe(input)
    w.unmount()
  })
  it('docked in the drawer, names the database scope and docks back beside the code', async () => {
    const db = useDatabaseStore()
    db.setAssistantDock('drawer')
    const w = mount(AssistantPanel, { props: { show: true, docked: true }, attachTo: '#app' })
    expect(w.get('header').text()).toContain('database')
    // the badge is not inside the truncating model label, so it stays visible in a narrow column
    expect(w.get('[data-test="scope-badge"]').element.parentElement!.className).not.toContain(
      'truncate'
    )
    const before = useAIStore().focusRequest
    await w.get('[data-test="undock-assistant"]').trigger('click')
    expect(db.assistantDock).toBe('code')
    expect(useAIStore().focusRequest).toBe(before + 1)
    const plain = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    expect(plain.find('[data-test="undock-assistant"]').exists()).toBe(false)
    expect(plain.get('header').text()).not.toContain('database')
    w.unmount()
    plain.unmount()
  })
  it('hands the focus to the panel beside the code when undocked, not to the one going away', async () => {
    const db = useDatabaseStore()
    db.setAssistantDock('drawer')
    const docked = mount(AssistantPanel, { props: { show: true, docked: true }, attachTo: '#app' })
    const beside = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await docked.get('[data-test="undock-assistant"]').trigger('click')
    await beside.vm.$nextTick()
    await beside.vm.$nextTick()
    expect(document.activeElement).toBe(beside.get('[data-test="composer-input"]').element)
    docked.unmount()
    beside.unmount()
  })

  it('opens the History list from its header', async () => {
    const w = mount(AssistantPanel, { props: { show: true }, attachTo: '#app' })
    await w.get('[data-test="conv-history"]').trigger('click')
    await w.vm.$nextTick()
    await w.vm.$nextTick()
    expect(
      document.querySelector('[data-test="conv-empty"], [data-test="conv-row"]')
    ).not.toBeNull()
    w.unmount()
  })
})

import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ToolRequest } from '@shared/types'
import Thread from './Thread.vue'
import AnswerMessage from './AnswerMessage.vue'
import { useAIStore } from '../../stores/aiStore'
import { useProjectStore } from '../../stores/projectStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useSessionStore } from '../../stores/sessionStore'
import { useNoticeStore } from '../../stores/noticeStore'

const api = {
  aiAnswerToolRequest: vi.fn(async () => {}),
  aiResolveToolResult: vi.fn(async () => {}),
  aiSendMessage: vi.fn(async () => {}),
  aiGetModels: vi.fn(async () => ({ available: true, models: [] })),
  readFile: vi.fn(async () => ({ content: '', editable: false })),
  migrationWrite: vi.fn(async () => 'database/migrations/2026_10_05_101500_add_x.php'),
  migrationPreview: vi.fn(async () => ({
    sql: ['alter table users add x int'],
    output: '',
    ms: 1,
    note: null,
    driver: 'sqlite',
    held: null
  })),
  platform: 'linux'
}

function permission(id: string): ToolRequest {
  return {
    id,
    conversationId: 'c',
    kind: 'permission',
    toolName: 'Bash',
    input: { command: 'ls' },
    canAlwaysAllow: false,
    description: 'Run a command',
    projectPath: '/sites/shop'
  }
}

type Exposed = { primaryCard: () => void; denyCard: () => void }

describe('Thread', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    api.aiAnswerToolRequest.mockClear()
    api.readFile.mockClear()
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

  it('renders the user bubble, the answer and its tool group in order', () => {
    const store = useAIStore()
    store.addUserMessage('why?', [{ kind: 'code', text: '$a', lines: 1, hash: 'h' }])
    store.applyActivity({
      conversationId: 'c',
      messageId: 'a1',
      toolCallId: 't1',
      toolName: 'Read',
      phase: 'call',
      input: { file_path: '/sites/shop/a.php' }
    })
    store.startStreaming('a1')
    store.appendStreamContent('Because.')
    store.finishStreaming()
    const w = mount(Thread)
    const kinds = [...w.get('[data-test="thread"]').element.children].map((c) =>
      c.getAttribute('data-test')
    )
    expect(kinds).toEqual(['user-message', 'answer', 'tool-group'])
    expect(w.get('[data-test="user-message"]').text()).toContain('Code · 1 line')
    expect(w.get('[data-test="user-message"]').text()).toContain('why?')
    expect(w.find('[data-test="answer-retry"]').exists()).toBe(true)
  })

  it('shows one card at a time and acts on the first with primaryCard / denyCard', async () => {
    const store = useAIStore()
    store.addUserMessage('do it')
    store.addToolRequest(permission('p1'))
    store.addToolRequest(permission('p2'))
    const w = mount(Thread)
    expect(w.findAll('[data-test="tool-card"]')).toHaveLength(1)
    expect(w.get('[data-test="card-queued"]').text()).toBe('1 more waiting')
    ;(w.vm as unknown as Exposed).primaryCard()
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('p1', { behavior: 'allow' })
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="tool-card"]')).toHaveLength(1)
    expect(w.find('[data-test="card-queued"]').exists()).toBe(false)
    ;(w.vm as unknown as Exposed).denyCard()
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('p2', { behavior: 'deny' })
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="tool-card"]')).toHaveLength(0)
  })

  it('shows the dots before the first chunk, then the live group and the streaming answer without a footer', async () => {
    const store = useAIStore()
    store.addUserMessage('go')
    const w = mount(Thread)
    expect(w.find('[data-test="thinking"]').exists()).toBe(true)
    store.applyActivity({
      conversationId: 'c',
      messageId: 'a2',
      toolCallId: 't1',
      toolName: 'Grep',
      phase: 'call',
      input: { pattern: 'x' }
    })
    store.startStreaming('a2')
    store.appendStreamContent('Looking…')
    await w.vm.$nextTick()
    expect(w.find('[data-test="thinking"]').exists()).toBe(false)
    expect(w.get('[data-test="tool-group"]').text()).toContain('1 tool call')
    expect(w.get('[data-test="answer"]').text()).toContain('Looking…')
    expect(w.find('[data-test="answer-footer"]').exists()).toBe(false)
  })
  it('never reads a file reference that leaves the project, whatever emitted it', async () => {
    const store = useAIStore()
    store.addUserMessage('q')
    store.startStreaming('a1')
    store.appendStreamContent('see')
    store.finishStreaming()
    const w = mount(Thread)
    const answer = w.findComponent(AnswerMessage)
    answer.vm.$emit('reference', { kind: 'file', path: '../../etc/passwd' })
    answer.vm.$emit('reference', { kind: 'file', path: '/etc/passwd' })
    await w.vm.$nextTick()
    expect(api.readFile).not.toHaveBeenCalled()
    answer.vm.$emit('reference', { kind: 'file', path: 'app/Models/User.php' })
    await w.vm.$nextTick()
    expect(api.readFile).toHaveBeenCalledWith('/sites/shop/app/Models/User.php')
  })
  it('Apply to file opens the diff first and writes only on Write', async () => {
    const store = useAIStore()
    store.addUserMessage('q')
    store.startStreaming('a1')
    store.appendStreamContent('```php:app/X.php\n$x = 1;\n```')
    store.finishStreaming()
    const writeFile = vi.fn(async () => ({ success: true }))
    ;(api as Record<string, unknown>).writeFile = writeFile
    api.readFile.mockResolvedValueOnce({ content: '', editable: false, missing: true } as never)
    const w = mount(Thread, { attachTo: '#app' })
    await w.get('[data-test="block-apply"]').trigger('click')
    await w.vm.$nextTick()
    await new Promise((r) => setTimeout(r, 0))
    expect(writeFile).not.toHaveBeenCalled()
    const overlay = document.getElementById('overlays')!
    expect(overlay.querySelector('[data-test="apply-write"]')).not.toBeNull()
    ;(overlay.querySelector('[data-test="apply-write"]') as HTMLButtonElement).click()
    await new Promise((r) => setTimeout(r, 0))
    expect(writeFile).toHaveBeenCalledWith('/sites/shop/app/X.php', '$x = 1;')
    await w.vm.$nextTick()
    expect(overlay.querySelector('[data-test="apply-write"]')).toBeNull()
    delete (api as Record<string, unknown>).writeFile
  })
  it('refuses an Apply whose path leaves the project, with a notice and no read', async () => {
    const store = useAIStore()
    store.addUserMessage('q')
    store.startStreaming('a1')
    store.appendStreamContent('```php:../../etc/hosts\nx\n```')
    store.finishStreaming()
    const w = mount(Thread, { attachTo: '#app' })
    await w.get('[data-test="block-apply"]').trigger('click')
    await w.vm.$nextTick()
    expect(
      document.getElementById('overlays')!.querySelector('[data-test="apply-write"]')
    ).toBeNull()
    expect(api.readFile).not.toHaveBeenCalled()
    expect(useNoticeStore().notices.some((n) => /outside the project/.test(n.message))).toBe(true)
  })
  it('commits a write card with primaryCard', async () => {
    const store = useAIStore()
    store.addUserMessage('do it')
    store.addToolRequest({
      ...permission('w1'),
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
    const w = mount(Thread)
    expect(w.get('[data-test="tool-card"]').text()).toContain('would delete 1 row')
    ;(w.vm as unknown as Exposed).primaryCard()
    await new Promise((r) => setTimeout(r, 0))
    expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('w1', { behavior: 'commit' })
  })

  it('shows a pending migration as its card, not as a tool card; ⌘↵ acts on it; the card stays under the answer', async () => {
    const store = useAIStore()
    store.addUserMessage('add x')
    store.addToolRequest({
      id: 'm1',
      conversationId: 'c',
      kind: 'migration',
      toolName: 'propose_migration',
      input: {},
      canAlwaysAllow: false,
      description: 'Add x',
      projectPath: '/sites/shop',
      migration: {
        description: 'Add x',
        name: 'add_x',
        source: '<?php',
        previous: null,
        replacesFile: null,
        sql: ['alter table users add x int'],
        previewMs: 1,
        previewNote: null,
        production: ['APP_ENV is production'],
        target: 'local',
        driver: 'sqlite',
        held: null,
        context: { projectPath: '/sites/shop' },
        breakGlass: false
      }
    })
    const w = mount(Thread)
    await w.vm.$nextTick()
    expect(w.find('[data-test="tool-card"]').exists()).toBe(false)
    expect(w.findAll('[data-test="migration-card"]')).toHaveLength(1)
    ;(w.vm as unknown as Exposed).primaryCard()
    await vi.waitFor(() =>
      expect(api.aiAnswerToolRequest).toHaveBeenCalledWith('m1', {
        behavior: 'migration',
        answer: { outcome: 'written', path: 'database/migrations/2026_10_05_101500_add_x.php' }
      })
    )
    store.startStreaming('a1')
    store.finishStreaming()
    await w.vm.$nextTick()
    expect(w.findAll('[data-test="migration-card"]')).toHaveLength(1)
  })

  it('Preview SQL on a held card asks main for the preview', async () => {
    const store = useAIStore()
    store.addUserMessage('add x')
    store.addToolRequest({
      id: 'm1',
      conversationId: 'c',
      kind: 'migration',
      toolName: 'propose_migration',
      input: {},
      canAlwaysAllow: false,
      description: 'Add x',
      projectPath: '/sites/shop',
      migration: {
        description: 'Add x',
        name: 'add_x',
        source: '<?php',
        previous: null,
        replacesFile: null,
        sql: [],
        previewMs: 0,
        previewNote: null,
        production: null,
        target: 'local',
        driver: 'sqlite',
        held: 'up() does more than Schema calls on literal values',
        context: { projectPath: '/sites/shop' },
        breakGlass: false
      }
    })
    const w = mount(Thread)
    await w.vm.$nextTick()
    await w.get('[data-test="mig-preview"]').trigger('click')
    await vi.waitFor(() => expect(store.migrations.m1.request.held).toBeNull())
    expect(api.migrationPreview).toHaveBeenCalledWith({ projectPath: '/sites/shop' }, '<?php')
  })
})

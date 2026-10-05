import { describe, it, expect, beforeEach, vi } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import type { PaletteItem } from '../composables/usePalette'
import { filesProvider } from './files'
import { capturesProvider } from './captures'
import { historyProvider } from './history'
import { commandsProvider } from './commands'
import { useFileStore } from '../stores/fileStore'
import { useHttpStore } from '../stores/httpStore'
import { useHistoryStore } from '../stores/historyStore'
import { useModalStack } from '../composables/useModalStack'

describe('palette providers', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {
      searchFiles: vi.fn().mockResolvedValue([{ name: 'User.php', path: '/p/app/Models/User.php' }])
    } as unknown as typeof window.electronAPI
    useModalStack().closeAll()
  })

  it('files: searches the project and opens the chosen file', async () => {
    const files = useFileStore()
    files.currentProjectPath = '/p'
    files.openFile = vi.fn()
    const items = await filesProvider.search('User', new AbortController().signal)
    expect(window.electronAPI.searchFiles).toHaveBeenCalledWith('/p', 'User')
    expect(items[0]).toMatchObject({ title: 'User.php', subtitle: 'app/Models/User.php' })
    filesProvider.select(items[0], { alt: false, meta: false })
    expect(files.openFile).toHaveBeenCalledWith('/p/app/Models/User.php')
  })

  it('files: returns nothing for an empty query', async () => {
    useFileStore().currentProjectPath = '/p'
    expect(await filesProvider.search('', new AbortController().signal)).toEqual([])
  })

  it('captures: lists requests when filtered to http and opens the detail modal', () => {
    const http = useHttpStore()
    http.requests.push({
      id: 'r1',
      timestamp: new Date().toISOString(),
      method: 'GET',
      url: 'https://x.test/posts/1',
      requestHeaders: {},
      requestBody: null,
      statusCode: 200,
      responseHeaders: {},
      responseBody: null,
      duration: 12,
      error: null
    })
    const items = capturesProvider.search(
      'posts',
      new AbortController().signal,
      'http'
    ) as PaletteItem[]
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ title: 'GET /posts/1', hint: '200' })
    capturesProvider.select(items[0], { alt: false, meta: false })
    expect(useModalStack().modalStack.value[0]).toMatchObject({ type: 'detail', panelType: 'http' })
  })

  it('history: offers Clear history as its first row (never cut off by the row limit) and runs it on select', () => {
    const history = useHistoryStore()
    history.entries.push({
      id: 'h1',
      runId: 'run_h1',
      source: { kind: 'user' },
      code: 'User::count()',
      output: '',
      outputFormat: 'text',
      timestamp: new Date().toISOString()
    })
    const clear = vi.fn()
    const items = historyProvider(vi.fn(), clear).search(
      '',
      new AbortController().signal
    ) as PaletteItem[]
    expect(items[0]).toMatchObject({ title: 'Clear history…' })
    expect(items[1]).toMatchObject({ title: 'User::count()' })
    historyProvider(vi.fn(), clear).select(items[0], { alt: false, meta: false })
    expect(clear).toHaveBeenCalled()
    expect(historyProvider(vi.fn(), clear).search('zzz', new AbortController().signal)).toEqual([])
  })

  it('history: first line as the title, loads into the editor', () => {
    const history = useHistoryStore()
    history.entries.push({
      id: 'h1',
      runId: 'run_h1',
      source: { kind: 'user' },
      code: '\n$u = User::first();\n$u->posts',
      output: '',
      outputFormat: 'text',
      timestamp: new Date().toISOString(),
      executionTime: 12
    })
    const load = vi.fn()
    const items = historyProvider(load, vi.fn()).search(
      'User',
      new AbortController().signal
    ) as PaletteItem[]
    expect(items[0]).toMatchObject({ title: '$u = User::first();', hint: '12 ms' })
    historyProvider(load, vi.fn()).select(items[0], { alt: false, meta: false })
    expect(load).toHaveBeenCalledWith('\n$u = User::first();\n$u->posts')
  })

  it('commands: offers the app commands with their keys and runs them', async () => {
    const deps = {
      clearOutput: vi.fn(),
      clearAllPanels: vi.fn(),
      autoLayout: vi.fn(),
      showShortcuts: vi.fn(),
      openPreferences: vi.fn()
    }
    const p = commandsProvider(deps)
    const items = await p.search('clear', new AbortController().signal)
    expect(items.map((i) => i.title)).toEqual(['Clear output', 'Clear all panels'])
    expect(items[0].hint).toBe('⌃L')
    p.select(items[1], { alt: false, meta: false })
    expect(deps.clearAllPanels).toHaveBeenCalled()
    expect((await p.search('', new AbortController().signal)).map((i) => i.title)).toEqual([
      'Clear output',
      'Clear all panels',
      'Auto Layout',
      'Keyboard shortcuts',
      'Preferences'
    ])
  })

  it('commands: the assistant — toggle with its key, and Ask that opens it with the composer focused', async () => {
    const assistant = { toggle: vi.fn(), ask: vi.fn() }
    const p = commandsProvider({
      clearOutput: vi.fn(),
      clearAllPanels: vi.fn(),
      autoLayout: vi.fn(),
      showShortcuts: vi.fn(),
      openPreferences: vi.fn(),
      assistant
    })
    const items = await p.search('assistant', new AbortController().signal)
    expect(items.map((i) => [i.title, i.hint])).toEqual([
      ['Toggle assistant', '⌘J'],
      ['Ask the assistant…', undefined]
    ])
    p.select(items[0], { alt: false, meta: false })
    expect(assistant.toggle).toHaveBeenCalled()
    p.select(items[1], { alt: false, meta: false })
    expect(assistant.ask).toHaveBeenCalled()
  })

  it('commands: the database — one Open table per table, a new SQL tab, the drawer toggle', async () => {
    const deps = {
      clearOutput: vi.fn(),
      clearAllPanels: vi.fn(),
      autoLayout: vi.fn(),
      showShortcuts: vi.fn(),
      openPreferences: vi.fn(),
      database: {
        tables: () => ['users', 'sites'],
        openTable: vi.fn(),
        newSqlTab: vi.fn(),
        toggle: vi.fn()
      }
    }
    const p = commandsProvider(deps)
    const items = await p.search('', new AbortController().signal)
    expect(items.map((i) => i.title)).toEqual(
      expect.arrayContaining([
        'Open table users',
        'Open table sites',
        'New SQL tab',
        'Toggle database drawer'
      ])
    )
    const open = (await p.search('open table users', new AbortController().signal))[0]
    p.select(open, { alt: false, meta: false })
    expect(deps.database.openTable).toHaveBeenCalledWith('users')
    expect(items.find((i) => i.title === 'New SQL tab')?.hint).toBe('⌘⇧T')
  })
})

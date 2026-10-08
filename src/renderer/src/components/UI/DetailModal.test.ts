import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
import DetailModal from './DetailModal.vue'
import { useModalStack } from '../../composables/useModalStack'

describe('DetailModal', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    useModalStack().closeAll()
  })

  it('renders as a large dialog titled after the entry and pops itself on Escape', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    const id = pushDetailModal(
      'sql',
      { query: 'select 1', time: 1.2, bindings: [] },
      'SQL Query #1',
      0
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    const dialog = document.querySelector<HTMLElement>('#overlays [role="dialog"]')!
    expect(dialog.style.width).toBe('1180px') // the detail views have the room
    expect(dialog.textContent).toContain('SQL Query #1')
    // the body is formatted off the main tick (rAF + setTimeout)
    await new Promise((r) => setTimeout(r, 30))
    await nextTick()
    expect(dialog.textContent).toContain('select 1')
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    )
    expect(modalStack.value.find((m) => m.id === id)).toBeUndefined()
    w.unmount()
  })

  it('renders a captured value through the value views', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    pushDetailModal(
      'output',
      {
        content: 'array:2 [ … ]',
        format: 'php-dump',
        value: {
          t: 'array',
          list: true,
          count: 2,
          items: [
            { k: 0, v: { t: 'int', v: 1 } },
            { k: 1, v: { t: 'int', v: 2 } }
          ]
        }
      },
      'Output #1',
      1
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    const dialog = document.querySelector('#overlays [role="dialog"]')!
    expect(dialog.querySelector('[data-test="view-tree"]')).not.toBeNull()
    expect(dialog.textContent).toContain('array (2)')
    w.unmount()
  })

  it('shows a logged array as a value — table, tree, json, php — with the message as the php text', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    pushDetailModal(
      'pail',
      {
        id: 'l1',
        timestamp: '2026-10-04T18:56:10.000Z',
        level: 'warning',
        message: "array (\n  0 => \n  array (\n    'id' => 1,\n    'name' => 'Sally',\n  ),\n)",
        raw: ''
      },
      'Log: WARNING'
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    const dialog = document.querySelector('#overlays [role="dialog"]')!
    expect(dialog.querySelector('[data-test="view-table"]')).not.toBeNull()
    expect(dialog.querySelector('[data-test="view-php"]')).not.toBeNull()
    expect(dialog.textContent).toContain('Sally')
    w.unmount()
  })

  it('shows the context of a logged value under it, and keeps it out of the php text', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    pushDetailModal(
      'pail',
      {
        id: 'l3',
        timestamp: 't',
        level: 'warning',
        message: "array (\n  'id' => 1,\n)",
        context: { user: '7' },
        raw: ''
      },
      'Log: WARNING'
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    const dialog = document.querySelector<HTMLElement>('#overlays [role="dialog"]')!
    const context = dialog.querySelector<HTMLElement>('[data-test="log-context"]')!
    expect(context.textContent).toContain('user')
    expect(context.textContent).toContain('7')
    dialog.querySelector<HTMLElement>('[data-test="view-php"]')!.click()
    await nextTick()
    expect(dialog.querySelector('pre')!.textContent).not.toContain('Context')
    w.unmount()
  })

  it('keeps a plain log message as text', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    pushDetailModal(
      'pail',
      {
        id: 'l2',
        timestamp: 't',
        level: 'info',
        message: 'checked',
        context: { id: '1' },
        raw: ''
      },
      'Log: INFO'
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    await new Promise((r) => setTimeout(r, 30)) // the text path highlights on a timer
    const dialog = document.querySelector('#overlays [role="dialog"]')!
    expect(dialog.querySelector('[data-test="view-tree"]')).toBeNull()
    expect(dialog.textContent).toContain('checked')
    expect(dialog.textContent).toContain('Context')
    w.unmount()
  })

  it('renders a request through the request view', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    pushDetailModal(
      'http',
      {
        id: 'r',
        timestamp: '',
        method: 'GET',
        url: 'https://x.test/a',
        requestHeaders: {},
        requestBody: null,
        statusCode: 200,
        responseHeaders: {},
        responseBody: '{"a":1}',
        duration: 5,
        error: null,
        timing: null
      },
      'HTTP Request #1',
      0
    )
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    expect(document.querySelector('#overlays [data-test="replay"]')).not.toBeNull()
    w.unmount()
  })

  it('printed JSON is indented and coloured as in the panel, and search still marks it', async () => {
    const { pushDetailModal, modalStack } = useModalStack()
    const printed = '{"user":{"id":1,"name":"Ada","admin":true}}'
    pushDetailModal('output', { content: printed, format: 'json' }, 'Output', 1)
    const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
    await nextTick()
    await new Promise((r) => setTimeout(r, 30))
    await nextTick()
    const dialog = document.querySelector<HTMLElement>('#overlays [role="dialog"]')!
    expect(dialog.querySelector('.theme-hl-key')?.textContent).toContain('user')
    expect(dialog.querySelector('.theme-hl-string')?.textContent).toContain('Ada')
    expect(dialog.textContent).toContain('\n  "user"')
    const search = dialog.querySelector<HTMLInputElement>('input[placeholder^="Search"]')!
    search.value = 'Ada'
    search.dispatchEvent(new Event('input'))
    await new Promise((r) => setTimeout(r, 400))
    await nextTick()
    expect(dialog.querySelector('mark')?.textContent).toBe('Ada')
    expect(dialog.querySelector('.theme-hl-key')).not.toBeNull()
    w.unmount()
  })

  describe('a dump', () => {
    const open = async (event: Record<string, unknown>) => {
      const { pushDetailModal, modalStack } = useModalStack()
      pushDetailModal(
        'debugger',
        {
          id: 'd',
          timestamp: '2026-10-08T18:52:47.000Z',
          type: 'log',
          content: 'x',
          ...event
        } as never,
        'Dump',
        0
      )
      const w = mount(DetailModal, { props: { modal: modalStack.value[0] } })
      await nextTick()
      await new Promise((r) => setTimeout(r, 30))
      await nextTick()
      return { w, dialog: document.querySelector<HTMLElement>('#overlays [role="dialog"]')! }
    }

    it('a value opens in the value views; the header names the kind, label, line and source', async () => {
      const { w, dialog } = await open({
        content: "[\n    'site' => 'shop',\n]",
        line: 3,
        source: 'ray',
        label: 'sites'
      })
      expect(dialog.querySelector('[data-test="view-tree"]')).not.toBeNull()
      const header = dialog.querySelector('[data-test="dump-meta"]')!.textContent!
      expect(header).toContain('array')
      expect(header).toContain('sites')
      expect(header).toContain('line 3')
      expect(header).toContain('ray')
      expect(dialog.textContent).not.toContain("eval()'d code")
      w.unmount()
    })

    it('a dump from elsewhere names its file and line', async () => {
      const { w, dialog } = await open({
        origin: { file: '/app/app/Jobs/SyncSite.php', line_number: 42 },
        source: 'laradumps'
      })
      const header = dialog.querySelector('[data-test="dump-meta"]')!.textContent!
      expect(header).toContain('Jobs/SyncSite.php:42')
      expect(dialog.querySelector('[data-test="dump-where"]')?.getAttribute('title')).toBe(
        '/app/app/Jobs/SyncSite.php:42'
      )
      expect(header).toContain('ds')
      w.unmount()
    })

    it('a measure shows its time and peak memory', async () => {
      const { w, dialog } = await open({
        type: 'measure',
        content: { name: 'default', time: 126.2, maxMemory: 42467328 }
      })
      const m = dialog.querySelector('[data-test="dump-measure"]')!.textContent!
      expect(m).toContain('126 ms')
      expect(m).toContain('40.5 MB')
      w.unmount()
    })

    it("a measure's first call says the timer started", async () => {
      const { w, dialog } = await open({
        type: 'measure',
        content: { name: 'default', time: 0, maxMemory: 0 }
      })
      expect(dialog.querySelector('[data-test="dump-measure"]')!.textContent).toContain(
        'timer started'
      )
      w.unmount()
    })

    it('an exception opens in the exception view', async () => {
      const { w, dialog } = await open({
        type: 'exception',
        content: { class: 'RuntimeException', message: 'Card declined' }
      })
      expect(dialog.textContent).toContain('RuntimeException')
      expect(dialog.textContent).toContain('Card declined')
      expect(dialog.querySelector('[data-test="view-tree"]')).toBeNull()
      w.unmount()
    })

    it('a trace opens as a stack: app frames shown, vendor frames folded', async () => {
      const { w, dialog } = await open({
        type: 'trace',
        content: {
          frames: [
            {
              file: '/app/app/Jobs/Sync.php',
              line: 3,
              call: 'App\\Jobs\\Sync::handle',
              isVendor: false
            },
            { file: '/app/vendor/x/Y.php', line: 9, call: 'call', isVendor: true }
          ]
        }
      })
      const frames = [...dialog.querySelectorAll('[data-test="stack-frame"]')]
      expect(frames).toHaveLength(1)
      expect(frames[0].textContent).toContain('Jobs/Sync.php:3')
      expect(frames[0].textContent).toContain('App\\Jobs\\Sync::handle')
      expect(dialog.textContent).toContain('Show 1 vendor frame')
      expect(dialog.querySelector('[data-test="view-tree"]')).toBeNull()
      w.unmount()
    })
  })
})

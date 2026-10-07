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
})

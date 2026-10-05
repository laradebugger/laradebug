import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import BreakGlassLogModal from './BreakGlassLogModal.vue'

describe('BreakGlassLogModal', () => {
  const writeText = vi.fn(async (_text: string) => {})
  beforeEach(() => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    setActivePinia(createPinia())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    window.electronAPI = new Proxy(
      {
        breakGlassLog: vi.fn(async () => [
          {
            at: '2026-10-05T02:10:00.000Z',
            project: '/sites/deployer',
            kind: 'ddl',
            sql: 'drop table waitlist',
            affected: null,
            ok: true,
            ms: 12
          },
          { at: '2026-10-05T02:00:00.000Z', project: '/sites/deployer', kind: 'start', until: 1 }
        ])
      },
      { get: (t, k) => (k in t ? t[k as keyof typeof t] : () => () => {}) }
    ) as never
  })

  it('lists the entries and copies them as a Markdown table', async () => {
    const w = mount(BreakGlassLogModal, {
      props: { open: true, projectPath: '/sites/deployer' },
      attachTo: '#app'
    })
    await flushPromises()
    expect(document.querySelectorAll('[data-test="bg-log-row"]')).toHaveLength(2)
    ;(document.querySelector('[data-test="bg-copy"]') as HTMLElement).click()
    await flushPromises()
    const md = writeText.mock.calls[0][0] as string
    expect(md).toContain('| Time | Kind | What | Rows | Result |')
    expect(md).toContain('drop table waitlist')
    w.unmount()
  })
})

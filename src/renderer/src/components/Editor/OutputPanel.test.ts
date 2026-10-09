import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import OutputPanel from './OutputPanel.vue'
import { useSettingsStore } from '../../stores/settingsStore'
import { useProjectStore } from '../../stores/projectStore'
import { useAIStore } from '../../stores/aiStore'

const result: ExecutionResult = {
  status: 'ok',
  resultMode: 'all',
  exception: null,
  parseError: null,
  notices: [],
  stderr: '',
  runId: 'run_test',
  source: { kind: 'user' },
  exitCode: 0,
  executionTime: 112,
  output: '1\n[1]',
  httpRequests: [],
  sqlQueries: [],
  blocks: [
    { kind: 'expression', index: 1, label: '$a', line: 1, text: '1', value: { t: 'int', v: 1 } },
    {
      kind: 'expression',
      index: 2,
      label: '[1]',
      line: 2,
      text: 'array:1 [\n  0 => 1\n]',
      value: { t: 'array', list: true, count: 1, items: [{ k: 0, v: { t: 'int', v: 1 } }] }
    }
  ]
}

describe('OutputPanel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {
      saveLayout: async () => {},
      getLayout: async () => null,
      updateSettings: async () => ({})
    } as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('is a mosaic panel counting the results, with the run time and the format switch', async () => {
    const w = mount(OutputPanel, { props: { result, isExecuting: false, startedAt: null } })
    expect(w.get('[data-test="panel-header"]').text()).toContain('Output')
    expect(w.get('[data-test="panel-header"]').text()).toContain('2')
    expect(w.text()).toContain('112 ms')
    await w.get('[data-test="row-2"] [data-test="toggle"]').trigger('click')
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).toContain('0 => 1')
    await w.get('[data-test="format-json"]').trigger('click')
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).toContain('[')
    // The chosen format is on: the toggle role fills it (not only the accent colour, ink reads like text in light)
    expect(w.get('[data-test="format-json"]').attributes('aria-pressed')).toBe('true')
    expect(w.get('[data-test="format-json"]').classes()).toContain('btn-toggle')
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).not.toContain('=>')
  })

  it('picks the results to show from an Auto ▾ menu with the three modes described', async () => {
    document.body.innerHTML = '<div id="app"></div><div id="overlays"></div>'
    const w = mount(OutputPanel, { props: { result, isExecuting: false, startedAt: null } })
    expect(w.get('[data-test="result-mode"]').text()).toContain('Auto')
    await w.get('[data-test="result-mode"]').trigger('click')
    const rows = [...document.querySelectorAll('[data-test^="result-mode-"]')]
    expect(rows.map((r) => r.getAttribute('data-test'))).toEqual([
      'result-mode-auto',
      'result-mode-all',
      'result-mode-explicit'
    ])
    expect(rows[0].getAttribute('aria-checked')).toBe('true')
    expect(rows[2].textContent).toContain('Printed')
    ;(rows[1] as HTMLElement).click()
    await w.vm.$nextTick()
    expect(useSettingsStore().resultMode).toBe('all')
    expect(w.get('[data-test="result-mode"]').text()).toContain('All')
  })

  it('offers Cancel while running and nothing to count before a run', () => {
    const running = mount(OutputPanel, {
      props: { result: null, isExecuting: true, startedAt: Date.now() }
    })
    expect(running.text()).toContain('Cancel')
    // the same destructive button as Cancel in the Code header
    const cancel = running.findAll('button').find((b) => b.text().includes('Cancel'))!
    expect(cancel.classes()).toContain('btn-danger')
    expect(running.get('[data-test="panel-header"]').text()).toContain('0')
  })

  it('shows the "Nothing was printed" line for a printed-mode run with no rows', () => {
    const w = mount(OutputPanel, {
      props: {
        result: { ...result, resultMode: 'explicit', blocks: [], output: '' },
        isExecuting: false,
        startedAt: null
      }
    })
    expect(w.text()).toContain('Nothing was printed')
    expect(w.text()).not.toContain('⌘↵ to run')
  })

  it('scrolls back to the top when a new result lands', async () => {
    const scrolled = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    const w = mount(OutputPanel, { props: { result, isExecuting: false, startedAt: null } })
    scrolled.mockClear()
    await w.setProps({ result: { ...result, executionTime: 7 } })
    await w.vm.$nextTick()
    expect(scrolled).toHaveBeenCalled()
    scrolled.mockRestore()
  })

  it('offers JSON for printed text that parses, through the same format switch', async () => {
    const printed = {
      ...result,
      resultMode: 'explicit' as const,
      blocks: [{ kind: 'output' as const, text: '{"a":1,"b":[2]}' }],
      output: '{"a":1,"b":[2]}'
    }
    const w = mount(OutputPanel, {
      props: { result: printed, isExecuting: false, startedAt: null }
    })
    expect(w.find('[data-test="format-json"]').exists()).toBe(true)
    await w.get('[data-test="format-json"]').trigger('click')
    expect(w.get('[data-test="single-output"]').text()).toContain('"a": 1')
  })
  it("marks the assistant's run in the header, with its code one click away", async () => {
    const assistant: ExecutionResult = {
      ...result,
      source: { kind: 'assistant', code: 'User::count();', model: 'claude-sonnet-4-5' }
    }
    const w = mount(OutputPanel, {
      props: { result: assistant, isExecuting: false, startedAt: null }
    })
    const header = w.get('[data-test="panel-header"]')
    expect(header.get('[data-test="assistant-marker"]').text()).toBe('assistant · sonnet')
    await header.get('[data-test="assistant-code"]').trigger('click')
    expect(useAIStore().codeView).toEqual({
      code: 'User::count();',
      model: 'claude-sonnet-4-5',
      line: null
    })
    const user = mount(OutputPanel, { props: { result, isExecuting: false, startedAt: null } })
    expect(user.find('[data-test="assistant-marker"]').exists()).toBe(false)
  })
  it('gives the exception an Ask that attaches it', async () => {
    const failed: ExecutionResult = {
      ...result,
      status: 'error',
      blocks: [],
      exception: {
        class: 'Illuminate\\Database\\QueryException',
        message: 'no such table: posts',
        line: 2,
        frames: []
      }
    }
    const w = mount(OutputPanel, { props: { result: failed, isExecuting: false, startedAt: null } })
    await w.get('[data-test="exception-ask"] [data-test="ask"]').trigger('click')
    expect(useAIStore().focused[0].attachment).toMatchObject({
      kind: 'exception',
      runId: 'run_test',
      exception: { class: 'Illuminate\\Database\\QueryException' }
    })
  })

  it('a snippet run says so in the header', () => {
    const w = mount(OutputPanel, {
      props: {
        result: { ...result, source: { kind: 'snippet', name: 'Failed deployments', code: 'x' } },
        isExecuting: false,
        startedAt: null
      }
    })
    expect(w.get('[data-test="snippet-marker"]').text()).toBe('ran snippet · defaults')
  })
})

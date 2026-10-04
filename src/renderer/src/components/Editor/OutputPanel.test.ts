import { describe, it, expect, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import OutputPanel from './OutputPanel.vue'
import { useProjectStore } from '../../stores/projectStore'

const result: ExecutionResult = {
  status: 'ok',
  resultMode: 'all',
  exception: null,
  parseError: null,
  notices: [],
  stderr: '',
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
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).toContain('0 => 1')
    await w.get('[data-test="format-json"]').trigger('click')
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).toContain('[')
    expect(w.get('[data-test="row-2"] [data-test="body"]').text()).not.toContain('=>')
  })

  it('offers Cancel while running and nothing to count before a run', () => {
    const running = mount(OutputPanel, {
      props: { result: null, isExecuting: true, startedAt: Date.now() }
    })
    expect(running.text()).toContain('Cancel')
    expect(running.get('[data-test="panel-header"]').text()).toContain('0')
  })
})

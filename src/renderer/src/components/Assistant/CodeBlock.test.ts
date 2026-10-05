import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import type { RunRecord } from '../../stores/aiStore'
import CodeBlock from './CodeBlock.vue'
import { useMosaicStore } from '../../stores/mosaicStore'

const result: ExecutionResult = {
  status: 'ok',
  resultMode: 'all',
  exception: null,
  parseError: null,
  notices: [],
  stderr: '',
  runId: 'run_1',
  source: { kind: 'assistant', code: 'User::count();', model: 'm' },
  exitCode: 0,
  executionTime: 112,
  output: '',
  httpRequests: [],
  blocks: [{ kind: 'expression', index: 1, label: 'User::count()', line: 1, text: '3' }],
  sqlQueries: [{ query: 'select count(*)', bindings: [], time: 0.9, origin: { line: 1, block: 1 } }]
}
const ran: RunRecord = { runId: 'run_1', code: 'User::count();', result }

const base = {
  index: 1,
  code: 'User::count();',
  language: 'php',
  file: null,
  open: true,
  ran: null,
  ledgerRunId: null,
  busy: false
}

describe('CodeBlock', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
  })

  it('labels the block, highlights it and offers Copy · Insert · Run for php', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true
    })
    const w = mount(CodeBlock, { props: base })
    expect(w.get('[data-test="block-label"]').text()).toContain('#1')
    expect(w.get('[data-test="block-label"]').text()).toContain('PHP')
    expect(w.get('[data-test="block-code"]').html()).toContain('hljs')
    await w.get('[data-test="block-copy"]').trigger('click')
    expect(write).toHaveBeenCalledWith('User::count();')
    await w.vm.$nextTick()
    expect(w.get('[data-test="block-copy"]').text()).toBe('Copied')
    await w.get('[data-test="block-insert"]').trigger('click')
    expect(w.emitted('insert')).toEqual([['User::count();']])
    await w.get('[data-test="block-replace"]').trigger('click')
    expect(w.emitted('replace')).toEqual([['User::count();']])
    await w.get('[data-test="block-run"]').trigger('click')
    expect(w.emitted('run')).toEqual([['User::count();']])
  })

  it('has no buttons while the fence is still open, no Run for sql, and a disabled Run while busy', () => {
    expect(
      mount(CodeBlock, { props: { ...base, open: false } })
        .find('[data-test="block-copy"]')
        .exists()
    ).toBe(false)
    const sql = mount(CodeBlock, { props: { ...base, language: 'sql', code: 'select 1' } })
    expect(sql.find('[data-test="block-run"]').exists()).toBe(false)
    expect(sql.find('[data-test="block-replace"]').exists()).toBe(false)
    expect(sql.find('[data-test="block-insert"]').exists()).toBe(true)
    const busy = mount(CodeBlock, { props: { ...base, busy: true } })
    expect(busy.get('[data-test="block-run"]').attributes('disabled')).toBeDefined()
  })

  it('offers Apply to the named file beside Insert', async () => {
    const w = mount(CodeBlock, { props: { ...base, file: 'app/Models/User.php' } })
    expect(w.get('[data-test="block-label"]').text()).toContain('app/Models/User.php')
    const apply = w.get('[data-test="block-apply"]')
    expect(apply.text()).toContain('Apply to User.php')
    await apply.trigger('click')
    expect(w.emitted('apply')).toEqual([['app/Models/User.php', 'User::count();']])
    expect(w.find('[data-test="block-insert"]').exists()).toBe(true)
  })

  it('shows the Ran line for a block that ran, following into the ledger only while it is the shown run', async () => {
    const follow = vi.spyOn(useMosaicStore(), 'follow')
    const w = mount(CodeBlock, { props: { ...base, ran, ledgerRunId: 'run_1' } })
    const line = w.get('[data-test="ran-line"]')
    expect(line.text()).toContain('Ran · 1 result · 1 query · 0.9 ms')
    await line.get('[data-test="ran-follow"]').trigger('click')
    expect(follow).toHaveBeenCalledWith({ kind: 'block', index: 1 })
    const gone = mount(CodeBlock, { props: { ...base, ran, ledgerRunId: 'run_9' } })
    expect(gone.find('[data-test="ran-follow"]').exists()).toBe(false)
    expect(mount(CodeBlock, { props: base }).find('[data-test="ran-line"]').exists()).toBe(false)
  })

  it('says when the run failed', () => {
    const failed: RunRecord = {
      ...ran,
      result: {
        ...result,
        status: 'error',
        exception: {
          class: 'Illuminate\\Database\\QueryException',
          message: 'x',
          frames: []
        } as never
      }
    }
    expect(
      mount(CodeBlock, { props: { ...base, ran: failed } })
        .get('[data-test="ran-line"]')
        .text()
    ).toContain('Ran · failed: QueryException')
  })
})

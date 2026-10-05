import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { AIMessage, ExecutionResult } from '@shared/types'
import type { RunRecord } from '../../stores/aiStore'
import type { ReferenceScope } from '../../assistant/references'
import AnswerMessage from './AnswerMessage.vue'
import CodeBlock from './CodeBlock.vue'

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
const runs: RunRecord[] = [{ runId: 'run_1', code: 'User::count();', result }]
const scope: ReferenceScope = {
  queries: 2,
  requests: 0,
  blocks: [1],
  lines: 3,
  hasFile: () => false
}

function message(content: string, over: Partial<AIMessage> = {}): AIMessage {
  return { id: 'a1', role: 'assistant', content, timestamp: '', ...over }
}

const base = { streaming: false, canRetry: true, runs, ledgerRunId: 'run_1', scope }

describe('AnswerMessage', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = {} as never
  })

  it('renders text and code segments in order, with the Ran line on the block that ran', () => {
    const w = mount(AnswerMessage, {
      props: {
        ...base,
        message: message(
          'Count them:\n\n```php\nUser::count();\n```\n\nThen again:\n\n```php\nUser::count();\n```\n\nDone.'
        )
      }
    })
    const children = w.get('[data-test="answer-body"]').element.children
    expect([...children].map((c) => c.getAttribute('data-test'))).toEqual([
      'answer-text',
      'code-block',
      'answer-text',
      'code-block',
      'answer-text'
    ])
    const blocks = w.findAllComponents(CodeBlock)
    expect(blocks[0].props('index')).toBe(1)
    expect(blocks[1].props('index')).toBe(2)
    expect(blocks[0].props('ran')).toEqual(runs[0])
    expect(blocks[1].props('ran')).toBeNull()
  })

  it('turns a resolvable reference into a chip that emits, and leaves an unresolvable one as text', async () => {
    const w = mount(AnswerMessage, {
      props: { ...base, message: message('See [query 1] and [query 9].') }
    })
    const chips = w.findAll('.ref-chip')
    expect(chips).toHaveLength(1)
    expect(w.text()).toContain('[query 9]')
    await chips[0].trigger('click')
    expect(w.emitted('reference')).toEqual([[{ kind: 'query', n: 1 }]])
  })

  it('ignores a chip the model forged in its own markup: only app-made buttons emit', async () => {
    const w = mount(AnswerMessage, {
      props: {
        ...base,
        message: message(
          'Open <span class="ref-chip" data-ref="file:../../etc/passwd">app/Models/User.php</span> and [query 1].'
        )
      }
    })
    const forged = w.find('span[data-ref]')
    if (forged.exists()) await forged.trigger('click')
    expect(w.emitted('reference') ?? []).toEqual([])
    await w.get('button.ref-chip').trigger('click')
    expect(w.emitted('reference')).toEqual([[{ kind: 'query', n: 1 }]])
  })

  it('relays Insert, Run and Apply from its blocks with the message id on Run', async () => {
    const w = mount(AnswerMessage, {
      props: { ...base, message: message('```php:app/X.php\n$x = 1;\n```') }
    })
    await w.get('[data-test="block-insert"]').trigger('click')
    expect(w.emitted('insert')).toEqual([['$x = 1;']])
    await w.get('[data-test="block-replace"]').trigger('click')
    expect(w.emitted('replace')).toEqual([['$x = 1;']])
    await w.get('[data-test="block-run"]').trigger('click')
    expect(w.emitted('run')).toEqual([['$x = 1;', 'a1']])
    await w.get('[data-test="block-apply"]').trigger('click')
    expect(w.emitted('apply')).toEqual([['app/X.php', '$x = 1;']])
  })

  it('shows no block buttons and no footer while streaming', () => {
    const w = mount(AnswerMessage, {
      props: { ...base, streaming: true, message: message('Try:\n```php\n$x = User::') }
    })
    expect(w.find('[data-test="block-copy"]').exists()).toBe(false)
    expect(w.find('[data-test="answer-footer"]').exists()).toBe(false)
    expect(w.get('[data-test="block-code"]').text()).toContain('User::')
  })

  it('has a footer with Copy, Retry when allowed, and the meta line', async () => {
    const write = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: write },
      configurable: true
    })
    const w = mount(AnswerMessage, {
      props: {
        ...base,
        message: message('Hello **there**', {
          meta: { model: 'claude-sonnet-4-5', ms: 9200, tokens: 4100 }
        })
      }
    })
    expect(w.get('[data-test="answer-meta"]').text()).toBe('sonnet · 9 s · 4.1k tokens')
    await w.get('[data-test="answer-copy"]').trigger('click')
    expect(write).toHaveBeenCalledWith('Hello **there**')
    await w.get('[data-test="answer-retry"]').trigger('click')
    expect(w.emitted('retry')).toHaveLength(1)
    const older = mount(AnswerMessage, {
      props: { ...base, canRetry: false, message: message('x', { meta: { model: 'm', ms: 450 } }) }
    })
    expect(older.find('[data-test="answer-retry"]').exists()).toBe(false)
    expect(older.get('[data-test="answer-meta"]').text()).toBe('m · 0.5 s')
  })
})

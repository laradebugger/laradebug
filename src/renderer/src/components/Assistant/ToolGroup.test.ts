import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import type { ExecutionResult } from '@shared/types'
import type { ToolActivityRow, RunRecord } from '../../stores/aiStore'
import ToolGroup from './ToolGroup.vue'
import { useProjectStore } from '../../stores/projectStore'
import { useFileStore } from '../../stores/fileStore'
import { useMosaicStore } from '../../stores/mosaicStore'

function row(over: Partial<ToolActivityRow>): ToolActivityRow {
  return {
    toolCallId: over.toolCallId ?? Math.random().toString(36),
    toolName: 'Read',
    status: 'completed',
    outcome: 'ok',
    at: 0,
    doneAt: 1000,
    ...over
  }
}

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

const rows = [
  row({
    toolName: 'Read',
    input: { file_path: '/proj/app/Models/Server.php' },
    at: 0,
    doneAt: 1000
  }),
  row({
    toolName: 'Grep',
    input: { pattern: 'hasManyThrough' },
    summary: '3 matches',
    at: 1000,
    doneAt: 2000
  }),
  row({
    toolName: 'Edit',
    input: { file_path: '/proj/app/Models/Server.php', old_string: 'a', new_string: 'a\nb' },
    at: 2000,
    doneAt: 5000
  }),
  row({
    toolName: 'mcp__laradebug__execute_tinker',
    input: { code: 'User::count();' },
    at: 5000,
    doneAt: 9000
  }),
  row({
    toolName: 'Bash',
    input: { command: 'php artisan migrate' },
    outcome: 'denied',
    at: 9000,
    doneAt: 12000
  }),
  row({
    toolName: 'Read',
    input: { file_path: '/proj/.env' },
    outcome: 'blocked',
    at: 12000,
    doneAt: 12000
  })
]

describe('ToolGroup', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    window.electronAPI = { readFile: vi.fn(async () => ({ content: '', editable: true })) } as never
    useProjectStore().projects = [{ id: 'p1', name: 'P', path: '/proj' }] as never
    useProjectStore().activeProjectId = 'p1'
  })

  it('shows the summary line and, when open, one row per call with what happened to it', async () => {
    const w = mount(ToolGroup, {
      props: { rows, open: false, live: false, runs, ledgerRunId: 'run_1' }
    })
    const toggle = w.get('[data-test="group-toggle"]')
    expect(toggle.text()).toContain('6 tool calls')
    expect(toggle.text()).toContain('read 3, edited 1, ran 2, 1 denied, 1 blocked')
    expect(toggle.text()).toContain('12 s')
    expect(toggle.attributes('aria-expanded')).toBe('false')
    expect(w.findAll('[data-test="group-row"]')).toHaveLength(0)
    await toggle.trigger('click')
    expect(w.emitted('toggle')).toHaveLength(1)

    await w.setProps({ open: true })
    const items = w.findAll('[data-test="group-row"]')
    expect(items).toHaveLength(6)
    expect(items[0].text()).toContain('Read app/Models/Server.php')
    expect(items[1].text()).toContain('3 matches')
    expect(items[2].text()).toContain('+1 −0')
    expect(items[3].text()).toContain('Ran in Tinker')
    expect(items[3].text()).toContain('1 result · 1 query · 0.9 ms')
    expect(items[4].text()).toContain('denied by you')
    expect(items[5].text()).toContain('blocked by Laradebug')
  })

  it('opens the edited file and follows a run into the ledger', async () => {
    const openFile = vi.spyOn(useFileStore(), 'openFile').mockResolvedValue()
    const follow = vi.spyOn(useMosaicStore(), 'follow')
    const w = mount(ToolGroup, {
      props: { rows, open: true, live: false, runs, ledgerRunId: 'run_1' }
    })
    const opens = w.findAll('[data-test="row-open"]')
    expect(opens).toHaveLength(2)
    await opens[0].trigger('click')
    expect(openFile).toHaveBeenCalledWith('/proj/app/Models/Server.php')
    await opens[1].trigger('click')
    expect(follow).toHaveBeenCalledWith({ kind: 'block', index: 1 })
  })

  it('shows no arrow for a run the ledger no longer shows, and a spinner while a call runs', () => {
    const w = mount(ToolGroup, {
      props: {
        rows: [
          rows[3],
          row({
            toolName: 'Read',
            input: { file_path: 'a.php' },
            status: 'calling',
            outcome: undefined,
            doneAt: undefined
          })
        ],
        open: true,
        live: true,
        runs,
        ledgerRunId: 'other'
      }
    })
    expect(w.findAll('[data-test="row-open"]')).toHaveLength(0)
    expect(w.find('[data-test="row-calling"]').exists()).toBe(true)
    expect(w.get('[data-test="group-toggle"]').text()).toContain('2 tool calls')
  })
})

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { setActivePinia, createPinia } from 'pinia'
import HistoryTab from './HistoryTab.vue'
import { useHistoryStore } from '../../stores/historyStore'
import type { RunHistoryEntry } from '@shared/types'

const now = new Date('2026-10-04T14:00:00')
const e = (
  id: string,
  timestamp: string,
  extra: Partial<RunHistoryEntry> = {}
): RunHistoryEntry => ({
  id,
  runId: id,
  source: { kind: 'user' },
  code: `${id};`,
  output: '',
  outputFormat: 'plain',
  timestamp,
  ...extra
})

describe('HistoryTab', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.useFakeTimers()
    vi.setSystemTime(now)
    useHistoryStore().entries = [
      e('a', '2026-10-04T13:58:00', {
        code: '$user = User::first();\n$count',
        summary: { status: 'ok', results: 5, queries: 2, requests: 0, warnings: 0, ms: 142 }
      }),
      e('b', '2026-10-04T13:57:00', {
        source: { kind: 'assistant', code: 'x', model: 'haiku' },
        summary: { status: 'ok', results: 1, queries: 1, requests: 0, warnings: 0, ms: 4 }
      }),
      e('c', '2026-10-04T13:29:00', {
        summary: {
          status: 'error',
          results: 0,
          queries: 0,
          requests: 0,
          warnings: 0,
          ms: 9,
          line: 'RuntimeException · no build step'
        }
      }),
      e('d', '2026-10-03T18:40:00'),
      e('e', '2026-10-03T18:30:00', { codeCut: true })
    ]
  })
  afterEach(() => vi.useRealTimers())

  it('groups by day with the summary, the error line, the assistant tag and the time', () => {
    const w = mount(HistoryTab)
    expect(w.findAll('[data-test="day"]').map((d) => d.text())).toEqual(['Today', 'Yesterday'])
    const rows = w.findAll('[data-test="run"]')
    expect(rows).toHaveLength(5)
    expect(rows[0].text()).toContain('$user = User::first();')
    expect(rows[0].text()).toContain('5 results · 2 queries · 142 ms')
    expect(rows[0].text()).toContain('2 min')
    expect(rows[1].text()).toContain('assistant')
    expect(rows[2].get('[data-test="run-line"]').text()).toBe('RuntimeException · no build step')
    expect(rows[3].text()).toContain('18:40')
    expect(rows[3].find('[data-test="run-line"]').exists()).toBe(false) // saved before summaries existed
    expect(rows[4].get('[data-test="run-line"]').text()).toBe('code cut at 20 KB')
  })

  it('loads a run on click and on Enter, and filters', async () => {
    const w = mount(HistoryTab)
    await w.findAll('[data-test="run"]')[3].trigger('click')
    expect(w.emitted('load')?.[0]).toEqual(['d;'])
    await w.findAll('[data-test="run"]')[0].trigger('keydown', { key: 'Enter' })
    expect(w.emitted('load')?.[1]).toEqual(['$user = User::first();\n$count'])
    await w.get('[data-test="filter"]').setValue('build')
    expect(w.findAll('[data-test="run"]')).toHaveLength(1)
  })

  it('offers Clear history next to the filter', async () => {
    const w = mount(HistoryTab)
    await w.get('[data-test="clear-history"]').trigger('click')
    expect(w.emitted('clear')).toHaveLength(1)
  })
  it('Snippet on a row saves that run as a snippet, without loading it', async () => {
    const w = mount(HistoryTab)
    await w.findAll('[data-test="run-snippet"]')[3].trigger('click')
    expect(w.emitted('snippet')?.[0]).toEqual(['d;'])
    expect(w.emitted('load')).toBeUndefined()
    // it sits over the code line: a filled chip, so the code does not show through
    expect(w.findAll('[data-test="run-snippet"]')[3].classes()).toContain('theme-bg-tertiary')
  })
})
